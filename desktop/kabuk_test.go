//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func ortam(t *testing.T) string {
	d := t.TempDir()
	t.Setenv("LOCALAPPDATA", d)
	return d
}

func yaz(t *testing.T, p, s string) {
	t.Helper()
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}
func oku(p string) string { b, _ := os.ReadFile(p); return string(b) }

func TestWriteSafe(t *testing.T) {
	d := ortam(t)
	p := filepath.Join(d, "çalışma modeli.sysml")
	for _, s := range []string{"bir", "iki daha uzun", "ü"} {
		if err := writeSafe(p, []byte(s)); err != nil || oku(p) != s {
			t.Fatalf("%q: %v %q", s, err, oku(p))
		}
	}
	if m, _ := filepath.Glob(filepath.Join(d, "~*")); len(m) > 0 {
		t.Fatalf("geçici dosya kaldı: %v", m)
	}
	os.Chmod(p, 0o444)
	if err := writeSafe(p, []byte("x")); !errors.Is(err, errReadOnly) || oku(p) != "ü" {
		t.Fatalf("salt okunur: %v", err)
	}
	os.Chmod(p, 0o644)
	if err := writeSafe(filepath.Join(d, "yok", "a.sysml"), []byte("x")); err == nil || errText(err) == "" {
		t.Fatal("olmayan klasör hatası bekleniyordu")
	}
}

func TestWriteSafeKilitliDosya(t *testing.T) {
	d := ortam(t)
	p := filepath.Join(d, "a.sysml")
	yaz(t, p, "eski")
	h, err := windows.CreateFile(strPtr(p), windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	// kısa süreli kilit (virüs tarayıcı) beklenir
	go func() { time.Sleep(200 * time.Millisecond); windows.CloseHandle(h) }()
	if err := writeSafe(p, []byte("yeni")); err != nil || oku(p) != "yeni" {
		t.Fatalf("kısa kilit: %v %q", err, oku(p))
	}
	h, _ = windows.CreateFile(strPtr(p), windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, 0, 0)
	err = writeSafe(p, []byte("üçüncü"))
	windows.CloseHandle(h)
	if err == nil || oku(p) != "yeni" || oku(p+".kurtarma") != "üçüncü" {
		t.Fatalf("kalıcı kilit: %v, dosya %q, kurtarma %q", err, oku(p), oku(p+".kurtarma"))
	}
	if !strings.Contains(errText(err), "başka bir programda") {
		t.Fatalf("ileti: %s", errText(err))
	}
}

func TestYedekler(t *testing.T) {
	d := ortam(t)
	p := filepath.Join(d, "Model.sysml")
	yaz(t, p, "x")
	yaz(t, filepath.Join(d, "Model_v2.sysml"), "x")
	writeBackup(filepath.Join(d, "Model_v2.sysml"), []byte("v2"), 5)
	var son string
	for i := 0; i < 4; i++ { // aynı saniyede
		f, err := writeBackup(p, []byte{byte('0' + i)}, 3)
		if err != nil {
			t.Fatal(err)
		}
		son = f
	}
	if l := backupList(p); len(l) != 3 || oku(son) != "3" {
		t.Fatalf("yedek sayısı %d", len(l))
	}
	if l := backupList(filepath.Join(d, "Model_v2.sysml")); len(l) != 1 {
		t.Fatalf("başka modelin yedeği karıştı / silindi: %d", len(l))
	}
}

func yarim(t *testing.T, path, text string, dirty bool) string {
	s, err := newSession()
	if err != nil {
		t.Fatal(err)
	}
	// aynı süreçte birden çok oturum: klasör adı ayrılsın
	yeni := s.dir + "-" + text
	s.autosave([]byte(text), path, dirty)
	windows.CloseHandle(s.lock)
	os.Rename(s.dir, yeni)
	return yeni
}

func TestAcilis(t *testing.T) {
	d := ortam(t)
	a, b := filepath.Join(d, "a.sysml"), filepath.Join(d, "b.sysml")
	yaz(t, a, "diskA")
	yaz(t, b, "diskB")

	// kaydedilmiş son dosya: eski otomatik kayıt değil, diskteki güncel içerik açılır
	yarim(t, a, "eskiA", false)
	updateState(func(s *state) { s.LastPath = a })
	_, o := scanSessions()
	s, _ := newSession()
	if st := prepareStart(args{}, s, o); st.ArgText != "diskA" || st.Dirty {
		t.Fatalf("son dosya: %+v", st)
	}
	s.remove()

	// yarım kalan oturum kurtarılır; ikincisi yedeklenir
	yarim(t, b, "yarimB", true)
	time.Sleep(5 * time.Millisecond)
	yarim(t, a, "yarimA", true)
	_, o = scanSessions()
	s, _ = newSession()
	st := prepareStart(args{}, s, o)
	if st.Autosave != "yarimA" || !st.Dirty || st.LastPath != a || len(st.Recovered) != 1 || oku(st.Recovered[0]) != "yarimB" {
		t.Fatalf("kurtarma: %+v", st)
	}
	if oku(filepath.Join(s.dir, "model.sysml")) != "yarimA" {
		t.Fatal("kurtarılan içerik yeni oturuma yazılmadı")
	}
	s.remove()

	// açılan dosyanın kendi yarım oturumu varsa o gelir; dosya sonradan değiştiyse bildirilir
	yarim(t, b, "yarimB2", true)
	time.Sleep(20 * time.Millisecond)
	yaz(t, b, "diskB2")
	_, o = scanSessions()
	s, _ = newSession()
	if st := prepareStart(args{path: b}, s, o); st.Autosave != "yarimB2" || !st.DiskNewer {
		t.Fatalf("aynı dosya: %+v", st)
	}
	if l, _ := scanSessions(); len(l) != 1 {
		t.Fatalf("canlı oturum sayısı %d", len(l))
	}
	s.remove()

	// v1.57 otomatik kaydı taşınır
	yaz(t, filepath.Join(appDir(), "autosave.sysml"), "eski sürüm")
	updateState(func(s *state) { s.LastPath = ""; s.Dirty = true })
	s, _ = newSession()
	if st := prepareStart(args{}, s, nil); st.Autosave != "eski sürüm" || !st.Dirty {
		t.Fatalf("v1.57 geçişi: %+v", st)
	}
	if _, err := os.Stat(filepath.Join(appDir(), "autosave.sysml")); err == nil {
		t.Fatal("eski otomatik kayıt kaldı")
	}
	s.remove()

	// olmayan dosya
	s, _ = newSession()
	if st := prepareStart(args{path: filepath.Join(d, "yok.sysml")}, s, nil); st.Error == "" || st.ArgText != "" {
		t.Fatalf("olmayan dosya: %+v", st)
	}
	s.remove()
}

func TestAyarVeSonDosyalar(t *testing.T) {
	ortam(t)
	v, gizli := "en", "x"
	setSetting("sysml-lang", &v)
	setSetting("baska", &gizli)
	setSetting("sysml-modeler-v1", &gizli)
	if m := loadSettings(); len(m) != 1 || m["sysml-lang"] != "en" {
		t.Fatalf("%v", m)
	}
	if tt := (func() string { return errText(errReadOnly) })(); !strings.Contains(tt, "read-only") {
		t.Fatal(tt)
	}
	setSetting("sysml-lang", nil)
	for i := 0; i < 20; i++ {
		addRecent(`C:\m\` + itoa(i) + ".sysml")
	}
	addRecent(`c:\M\15.sysml`)
	if r := loadState().Recent; len(r) != 12 || r[0] != `c:\M\15.sysml` || strings.Contains(strings.Join(r[1:], " "), `\15.`) {
		t.Fatalf("%v", r)
	}
	if a := parseArgs([]string{"--yeni", `C:\m\a b.sysml`}); !a.yeni || a.path != `C:\m\a b.sysml` {
		t.Fatalf("%+v", a)
	}
}

func TestPencereYeri(t *testing.T) {
	if r, _ := startRect(nil, 0); r.R <= r.L || r.B <= r.T {
		t.Fatalf("%+v", r)
	}
	// artık bağlı olmayan ekrandaki yer kullanılmaz
	if r, _ := startRect(&winPos{X: 90000, Y: 90000, W: 1200, H: 800}, 0); r.L > 20000 {
		t.Fatalf("ekran dışı: %+v", r)
	}
}
