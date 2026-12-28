//go:build windows

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"golang.org/x/sys/windows"
)

// ---- kalıcı durum: %LOCALAPPDATA%\SysMLModelleyici ----
//
//	state.json     son dosya, son klasör, son dosyalar, pencere yeri
//	ayarlar.json   sayfa ayarları (dil, tema, ad…)
//	oturum\<id>\   her pencerenin otomatik kaydı; kilit dosyası pencere yaşadıkça açıktır
//	yedek\         model klasörüne yazılamayan yedekler

type winPos struct {
	X, Y, W, H int32
	Max        bool
}

type state struct {
	LastPath string   `json:"lastPath"`
	LastDir  string   `json:"lastDir"`
	Dirty    bool     `json:"dirty,omitempty"` // yalnız v1.57 ve öncesinin otomatik kaydı için okunur
	Recent   []string `json:"recent,omitempty"`
	Win      *winPos  `json:"win,omitempty"`
}

func appDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		base = os.TempDir()
	}
	d := filepath.Join(base, "SysMLModelleyici")
	os.MkdirAll(d, 0o755)
	return d
}

func sessionsDir() string { return filepath.Join(appDir(), "oturum") }

// Kurulu sürümde kaldırıcı exe'nin yanındadır
func runMode() string {
	if exe, err := os.Executable(); err == nil {
		if m, _ := filepath.Glob(filepath.Join(filepath.Dir(exe), "unins*.exe")); len(m) > 0 {
			return "kurulu"
		}
	}
	return "tasinabilir"
}

// Aynı anda açık pencereler ortak dosyaları birbirinin üzerine yazmasın
func globalLock(name string) func() {
	runtime.LockOSThread() // Windows mutex'i iş parçacığına aittir
	n, _ := windows.UTF16PtrFromString("Local\\SysMLModelleyici-" + name)
	h, err := windows.CreateMutex(nil, false, n)
	if h == 0 {
		logf("kilit oluşturulamadı: %v", err)
		return runtime.UnlockOSThread
	}
	r, _ := windows.WaitForSingleObject(h, 15000)
	return func() {
		if r == windows.WAIT_OBJECT_0 || r == windows.WAIT_ABANDONED {
			windows.ReleaseMutex(h)
		}
		windows.CloseHandle(h)
		runtime.UnlockOSThread()
	}
}

func loadState() state {
	var s state
	if b, err := os.ReadFile(filepath.Join(appDir(), "state.json")); err == nil {
		json.Unmarshal(b, &s)
	}
	return s
}

func updateState(f func(*state)) {
	runLocked("durum", func() {
		s := loadState()
		f(&s)
		b, _ := json.Marshal(s)
		if err := writeSafe(filepath.Join(appDir(), "state.json"), b); err != nil {
			logf("durum yazılamadı: %v", err)
		}
	})
}

// Kısa (8.3) yol adını uzun hâline çevirir: aynı dosya iki ayrı dosya gibi görünmesin
func longPath(p string) string {
	q := strPtr(p)
	if q == nil {
		return p
	}
	b := make([]uint16, 32768)
	if n, err := windows.GetLongPathName(q, &b[0], uint32(len(b))); err != nil || n == 0 || n >= uint32(len(b)) {
		return p
	}
	return windows.UTF16ToString(b)
}

func addRecent(p string) {
	p = longPath(p)
	updateState(func(s *state) {
		s.LastPath = p
		s.LastDir = filepath.Dir(p)
		out := []string{p}
		for _, x := range s.Recent {
			if !strings.EqualFold(x, p) && len(out) < 12 {
				out = append(out, x)
			}
		}
		s.Recent = out
	})
	shAddRecent(p)
}

func loadSettings() map[string]string {
	m := map[string]string{}
	if b, err := os.ReadFile(filepath.Join(appDir(), "ayarlar.json")); err == nil {
		json.Unmarshal(b, &m)
	}
	return m
}

func setSetting(k string, v *string) {
	if !strings.HasPrefix(k, "sysml-") || strings.HasPrefix(k, "sysml-modeler") || len(k) > 200 || (v != nil && len(*v) > 64*1024) {
		return
	}
	runLocked("ayar", func() {
		m := loadSettings()
		if v == nil {
			delete(m, k)
		} else {
			m[k] = *v
		}
		b, _ := json.MarshalIndent(m, "", " ")
		if err := writeSafe(filepath.Join(appDir(), "ayarlar.json"), b); err != nil {
			logf("ayar yazılamadı: %v", err)
		}
	})
}

// t: kabuk iletilerinin dili sayfadaki TR | EN seçimini izler
func t(tr, en string) string {
	if loadSettings()["sysml-lang"] == "en" {
		return en
	}
	return tr
}

// ---- oturumlar ----
type sesInfo struct {
	Path  string `json:"path"`
	Dirty bool   `json:"dirty"`
	Hwnd  uint64 `json:"hwnd"`
	Time  int64  `json:"time"`
}

type session struct {
	id, dir string
	lock    windows.Handle
	info    sesInfo
}

func (s *session) saveInfo() error {
	s.info.Time = time.Now().UnixMilli()
	b, _ := json.Marshal(s.info)
	return writeSafe(filepath.Join(s.dir, "bilgi.json"), b)
}

func (s *session) autosave(data []byte, path string, dirty bool) error {
	if err := writeSafe(filepath.Join(s.dir, "model.sysml"), data); err != nil {
		return err
	}
	s.info.Path, s.info.Dirty = path, dirty
	return s.saveInfo()
}

func (s *session) remove() {
	if s.lock != 0 {
		windows.CloseHandle(s.lock)
		s.lock = 0
	}
	os.RemoveAll(s.dir)
}

func openLock(p string, mode uint32) (windows.Handle, error) {
	n, err := windows.UTF16PtrFromString(p)
	if err != nil {
		return 0, err
	}
	h, err := windows.CreateFile(n, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, mode,
		windows.FILE_ATTRIBUTE_NORMAL|windows.FILE_FLAG_DELETE_ON_CLOSE, 0)
	if err != nil {
		return 0, err
	}
	return h, nil
}

func newSession() (*session, error) {
	id := fmt.Sprintf("%s-%d", time.Now().Format("20060102-150405"), os.Getpid())
	d := filepath.Join(sessionsDir(), id)
	if err := os.MkdirAll(d, 0o755); err != nil {
		return nil, err
	}
	h, err := openLock(filepath.Join(d, "kilit"), windows.CREATE_ALWAYS)
	if err != nil {
		return nil, err
	}
	s := &session{id: id, dir: d, lock: h}
	return s, s.saveInfo()
}

// Kilit dosyası başka bir süreçte açıksa pencere yaşıyordur
func isLive(dir string) bool {
	h, err := openLock(filepath.Join(dir, "kilit"), windows.OPEN_EXISTING)
	if err == nil {
		windows.CloseHandle(h)
		return false
	}
	return err == windows.ERROR_SHARING_VIOLATION
}

func readSession(dir string) session {
	s := session{id: filepath.Base(dir), dir: dir}
	if b, err := os.ReadFile(filepath.Join(dir, "bilgi.json")); err == nil {
		json.Unmarshal(b, &s.info)
	}
	return s
}

// En yeni önce
func scanSessions() (live, orphans []session) {
	ents, _ := os.ReadDir(sessionsDir())
	for _, e := range ents {
		if !e.IsDir() {
			continue
		}
		d := filepath.Join(sessionsDir(), e.Name())
		if isLive(d) {
			live = append(live, readSession(d))
		} else {
			orphans = append(orphans, readSession(d))
		}
	}
	by := func(a []session) { sort.Slice(a, func(i, j int) bool { return a[i].info.Time > a[j].info.Time }) }
	by(live)
	by(orphans)
	return
}

func samePath(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	if strings.EqualFold(filepath.Clean(a), filepath.Clean(b)) {
		return true
	}
	x, e1 := os.Stat(a) // aynı dosya farklı yolla açılmış olabilir (Z:\ ve \\sunucu\…)
	y, e2 := os.Stat(b)
	return e1 == nil && e2 == nil && os.SameFile(x, y)
}

func findByPath(l []session, p string) *session {
	for i := range l {
		if samePath(l[i].info.Path, p) {
			return &l[i]
		}
	}
	return nil
}

// ---- açılışta hangi model? ----
type startInfo struct {
	ArgPath   string   `json:"argPath,omitempty"`
	ArgText   string   `json:"argText,omitempty"`
	Autosave  string   `json:"autosave,omitempty"`
	LastPath  string   `json:"lastPath,omitempty"`
	Dirty     bool     `json:"dirty,omitempty"`
	Recovered []string `json:"recovered,omitempty"` // yedeğe alınan diğer yarım kalmış oturumlar
	Error     string   `json:"error,omitempty"`
	DiskNewer bool     `json:"diskNewer,omitempty"` // kurtarılan modelin dosyası sonradan değişmiş
}

func prepareStart(a args, ses *session, orphans []session) startInfo {
	var st startInfo
	s0 := loadState()
	// v1.57 ve öncesi: tek autosave.sysml + state.json
	legacy := filepath.Join(appDir(), "autosave.sysml")
	if _, err := os.Stat(legacy); err == nil {
		orphans = append(orphans, session{dir: "", info: sesInfo{Path: s0.LastPath, Dirty: s0.Dirty}})
	}
	model := func(o session) string {
		if o.dir == "" {
			return legacy
		}
		return filepath.Join(o.dir, "model.sysml")
	}
	drop := func(o session) {
		if o.dir == "" {
			os.Remove(legacy)
		} else {
			os.RemoveAll(o.dir)
		}
	}
	adopted := false
	for _, o := range orphans {
		b, err := os.ReadFile(model(o))
		if err != nil || len(b) == 0 || !o.info.Dirty {
			drop(o)
			continue
		}
		want := !adopted && !a.yeni && (a.path == "" || samePath(o.info.Path, a.path))
		if a.kurtar != "" {
			want = o.id == a.kurtar
			if !want {
				continue
			}
		}
		if want {
			// önce yeni oturuma yaz, sonra eskisini sil: arada kapanma veri kaybettirmez
			if err := ses.autosave(b, o.info.Path, true); err == nil {
				st.Autosave, st.LastPath, st.Dirty, adopted = string(b), o.info.Path, true, true
				if fi, err := os.Stat(o.info.Path); err == nil && o.info.Time > 0 && fi.ModTime().UnixMilli() > o.info.Time {
					st.DiskNewer = true
				}
				drop(o)
			}
			continue
		}
		p := o.info.Path
		if p == "" {
			p = "kaydedilmemis.sysml"
		}
		if f, err := writeBackup(p, b, 20); err == nil {
			st.Recovered = append(st.Recovered, f)
			drop(o)
		} else {
			logf("kurtarılan oturum yedeklenemedi, yerinde bırakıldı: %v", err)
		}
	}
	if adopted {
		return st
	}
	p := a.path
	if p == "" && !a.yeni && a.kurtar == "" {
		p = s0.LastPath
	}
	if p != "" {
		if b, err := os.ReadFile(p); err != nil {
			st.Error = filepath.Base(p) + ": " + errText(err)
			logf("açılamadı: %v", err)
		} else {
			st.ArgPath, st.ArgText = p, string(b)
			ses.info.Path = p
			ses.saveInfo()
			if strings.EqualFold(filepath.Ext(p), ".sysml") || strings.EqualFold(filepath.Ext(p), ".json") {
				addRecent(p)
			}
		}
	}
	return st
}
