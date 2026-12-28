//go:build windows

package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	comdlg32         = windows.NewLazySystemDLL("comdlg32.dll")
	pGetSaveFileName = comdlg32.NewProc("GetSaveFileNameW")
	pGetOpenFileName = comdlg32.NewProc("GetOpenFileNameW")
	pCommDlgErr      = comdlg32.NewProc("CommDlgExtendedError")
	kernel32         = windows.NewLazySystemDLL("kernel32.dll")
	pReplaceFile     = kernel32.NewProc("ReplaceFileW")
)

func runLocked(name string, f func()) { u := globalLock(name); defer u(); f() }

// ---- güvenli yazma ----
// Yeni içerik aynı klasörde geçici dosyaya yazılıp diske işlenir, sonra eskisinin yerine geçirilir:
// elektrik kesilse bile dosya ya eski ya yeni hâliyle durur.
func writeSafe(path string, data []byte) error {
	if st, err := os.Stat(path); err == nil && st.Mode().Perm()&0o200 == 0 {
		return &fs.PathError{Op: "write", Path: path, Err: errReadOnly}
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), "~"+filepath.Base(path)+".*.tmp")
	if err != nil {
		// klasöre yeni dosya eklenemiyor ama dosyanın kendisi yazılabilir olabilir
		if _, e := os.Stat(path); e == nil {
			return overwrite(path, data)
		}
		return err
	}
	name := tmp.Name()
	_, err = tmp.Write(data)
	if err == nil {
		err = tmp.Sync()
	}
	if e := tmp.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(name)
		return err
	}
	// virüs tarayıcı / bulut eşitleme dosyayı kısa süre tutabilir
	for i := 0; i < 6; i++ {
		if err = replaceFile(name, path); err == nil {
			return nil
		}
		time.Sleep(time.Duration(40<<i) * time.Millisecond)
	}
	if e := overwrite(path, data); e != nil {
		// yeni içerik kaybolmasın: geçici dosya kurtarma adıyla bırakılır
		keep := path + ".kurtarma"
		if os.Rename(name, keep) != nil {
			keep = name
		}
		logf("yazılamadı: %v; içerik %s dosyasında", e, keep)
		return e
	}
	os.Remove(name)
	return nil
}

func replaceFile(from, to string) error {
	if _, err := os.Stat(to); err == nil {
		// ReplaceFile hedefin izinlerini ve oluşturma tarihini korur
		r, _, _ := pReplaceFile.Call(uintptr(unsafe.Pointer(strPtr(to))), uintptr(unsafe.Pointer(strPtr(from))), 0, 0, 0, 0)
		if r != 0 {
			return nil
		}
	}
	return windows.MoveFileEx(strPtr(from), strPtr(to), windows.MOVEFILE_REPLACE_EXISTING|windows.MOVEFILE_WRITE_THROUGH)
}

// Yerine geçirme mümkün değilse son çare: eski içerik önce yerel yedeğe alınır
func overwrite(path string, data []byte) error {
	if old, err := os.ReadFile(path); err == nil && len(old) > 0 {
		d := filepath.Join(appDir(), "yedek")
		os.MkdirAll(d, 0o755)
		os.WriteFile(filepath.Join(d, "onceki_"+filepath.Base(path)), old, 0o644)
	}
	fh, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	_, err = fh.Write(data)
	if err == nil {
		err = fh.Sync()
	}
	if e := fh.Close(); err == nil {
		err = e
	}
	return err
}

var errReadOnly = errors.New("salt okunur")

func errText(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, errReadOnly):
		return t("dosya salt okunur; Farklı kaydet'i kullanın", "the file is read-only; use Save as")
	case errors.Is(err, windows.ERROR_SHARING_VIOLATION), errors.Is(err, windows.ERROR_LOCK_VIOLATION):
		return t("dosya başka bir programda açık", "the file is open in another program")
	case errors.Is(err, windows.ERROR_DISK_FULL), errors.Is(err, windows.ERROR_HANDLE_DISK_FULL):
		return t("diskte yer kalmadı", "the disk is full")
	case errors.Is(err, fs.ErrPermission):
		return t("bu konuma yazma / okuma izniniz yok", "you do not have permission for this location")
	case errors.Is(err, windows.ERROR_BAD_NETPATH), errors.Is(err, windows.ERROR_BAD_NET_NAME), errors.Is(err, windows.ERROR_NETNAME_DELETED):
		return t("ağ konumuna ulaşılamıyor", "the network location cannot be reached")
	case errors.Is(err, fs.ErrNotExist):
		return t("dosya veya klasör bulunamadı", "the file or folder was not found")
	}
	return err.Error()
}

// ---- dönen yedekler ----
// <dosya klasörü>\.yedek\<ad>_YYYYMMDD-HHMMSS<uzantı>; klasöre yazılamıyorsa uygulama klasörüne
func backupDir(path string) string {
	if filepath.IsAbs(path) {
		d := filepath.Join(filepath.Dir(path), ".yedek")
		if err := os.MkdirAll(d, 0o755); err == nil {
			if f, err := os.CreateTemp(d, "w*"); err == nil {
				n := f.Name()
				f.Close()
				os.Remove(n)
				return d
			}
		}
	}
	d := filepath.Join(appDir(), "yedek")
	os.MkdirAll(d, 0o755)
	return d
}

type backupItem struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Size  int64  `json:"size"`
	Mtime string `json:"mtime"`
}

func stampOK(s string) bool { // YYYYMMDD-HHMMSS (-n)
	if len(s) < 15 || s[8] != '-' {
		return false
	}
	for i, c := range s[:15] {
		if i != 8 && (c < '0' || c > '9') {
			return false
		}
	}
	return true
}

func backupList(path string) []backupItem {
	base := filepath.Base(path)
	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext) + "_"
	out := []backupItem{}
	seen := map[string]bool{}
	dirs := []string{filepath.Join(appDir(), "yedek")}
	if filepath.IsAbs(path) {
		dirs = append([]string{filepath.Join(filepath.Dir(path), ".yedek")}, dirs...)
	}
	for _, d := range dirs {
		ents, err := os.ReadDir(d)
		if err != nil {
			continue
		}
		for _, e := range ents {
			n := e.Name()
			// ad "Model" iken "Model_v2_2026…" başka bir dosyanın yedeğidir: damga hemen ardından gelmeli
			if e.IsDir() || !strings.HasPrefix(n, stem) || !strings.HasSuffix(n, ext) || seen[n] || !stampOK(strings.TrimSuffix(n[len(stem):], ext)) {
				continue
			}
			info, err := e.Info()
			if err != nil {
				continue
			}
			seen[n] = true
			out = append(out, backupItem{n, filepath.Join(d, n), info.Size(), info.ModTime().UTC().Format(time.RFC3339)})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name > out[j].Name })
	return out
}

func writeBackup(path string, data []byte, keep int) (string, error) {
	if keep < 1 {
		keep = 10
	}
	base := filepath.Base(path)
	ext := filepath.Ext(base)
	d := backupDir(path)
	stem := strings.TrimSuffix(base, ext) + "_" + time.Now().Format("20060102-150405")
	full := filepath.Join(d, stem+ext)
	for i := 2; ; i++ { // aynı saniyede ikinci yedek öncekini ezmesin
		if _, err := os.Stat(full); err != nil {
			break
		}
		full = filepath.Join(d, stem+"-"+itoa(i)+ext)
	}
	if err := writeSafe(full, data); err != nil {
		return "", err
	}
	if l := backupList(path); len(l) > keep {
		for _, x := range l[keep:] {
			os.Remove(x.Path)
		}
	}
	return full, nil
}

// ---- dosya diyalogları ----
type openFileName struct {
	lStructSize       uint32
	hwndOwner         uintptr
	hInstance         uintptr
	lpstrFilter       *uint16
	lpstrCustomFilter *uint16
	nMaxCustFilter    uint32
	nFilterIndex      uint32
	lpstrFile         *uint16
	nMaxFile          uint32
	lpstrFileTitle    *uint16
	nMaxFileTitle     uint32
	lpstrInitialDir   *uint16
	lpstrTitle        *uint16
	Flags             uint32
	nFileOffset       uint16
	nFileExtension    uint16
	lpstrDefExt       *uint16
	lCustData         uintptr
	lpfnHook          uintptr
	lpTemplateName    *uint16
	pvReserved        uintptr
	dwReserved        uint32
	FlagsEx           uint32
}

const (
	ofnOverwritePrompt = 0x2
	ofnHideReadOnly    = 0x4
	ofnNoChangeDir     = 0x8
	ofnPathMustExist   = 0x800
	ofnFileMustExist   = 0x1000
	ofnExplorer        = 0x80000
)

// "Açıklama|*.ext|Açıklama2|*.a;*.b" -> UTF-16 çift NUL sonlu filtre
func filterUTF16(f string) *uint16 {
	if f == "" {
		f = "Tüm dosyalar (*.*)|*.*"
	}
	u := utf16.Encode([]rune(strings.ReplaceAll(f, "|", "\x00") + "\x00\x00"))
	return &u[0]
}

func strPtr(s string) *uint16 {
	if s == "" {
		return nil
	}
	p, _ := windows.UTF16PtrFromString(s)
	return p
}

func defExtOf(filter string) string {
	parts := strings.Split(filter, "|")
	if len(parts) >= 2 {
		if e := strings.TrimPrefix(strings.Split(parts[1], ";")[0], "*."); e != "*" {
			return e
		}
	}
	return ""
}

// Yalnız arayüz iş parçacığında çağrılır
func fileDialog(owner uintptr, save bool, defName, filter string) string {
	buf := make([]uint16, 32768)
	if defName != "" {
		copy(buf[:len(buf)-1], utf16.Encode([]rune(defName)))
	}
	dir := loadState().LastDir
	if st, err := os.Stat(dir); dir == "" || err != nil || !st.IsDir() {
		dir, _ = windows.KnownFolderPath(windows.FOLDERID_Documents, 0) // OneDrive'a taşınmış Belgeler de bulunur
	}
	ofn := openFileName{
		hwndOwner: owner, lpstrFilter: filterUTF16(filter), nFilterIndex: 1,
		lpstrFile: &buf[0], nMaxFile: uint32(len(buf)), lpstrInitialDir: strPtr(dir),
		Flags: ofnExplorer | ofnNoChangeDir | ofnPathMustExist | ofnHideReadOnly,
	}
	ofn.lStructSize = uint32(unsafe.Sizeof(ofn))
	var r uintptr
	if save {
		ofn.lpstrDefExt = strPtr(defExtOf(filter))
		ofn.Flags |= ofnOverwritePrompt
		r, _, _ = pGetSaveFileName.Call(uintptr(unsafe.Pointer(&ofn)))
	} else {
		ofn.Flags |= ofnFileMustExist
		r, _, _ = pGetOpenFileName.Call(uintptr(unsafe.Pointer(&ofn)))
	}
	runtime.KeepAlive(buf)
	if r == 0 {
		if c, _, _ := pCommDlgErr.Call(); c != 0 {
			logf("dosya penceresi hatası: 0x%x", c)
		}
		return ""
	}
	p := windows.UTF16ToString(buf)
	updateState(func(s *state) { s.LastDir = filepath.Dir(p) })
	return p
}
