//go:build windows

// SysML Modelleyici — Windows masaüstü kabuğu (taşınabilir ve kurulu sürüm aynı koddur).
// Arayüz, Windows'taki WebView2 (Edge) motoruyla kendi penceresinde gösterilir;
// internet ve yönetici yetkisi gerekmez.
//
//	main.go     açılış: komut satırı, hangi pencere / hangi model
//	pencere.go  pencere, ileti döngüsü, WebView2, kapanış onayı
//	kopru.go    sayfanın çağırdığı native* işlevleri
//	oturum.go   pencere başına oturum, kurtarma, ayarlar, son dosyalar
//	dosya.go    güvenli yazma, yedekler, dosya diyalogları
//	gunluk.go   günlük ve çökme kaydı
package main

import (
	_ "embed"
	"os"
	"path/filepath"
	"strings"
	"time"
)

//go:embed app.html
var appHTML []byte

const appName = "SysML Modelleyici"

// Derlemede -ldflags "-X main.version=..." ile verilir
var version = "gelistirme"

type args struct {
	path   string
	yeni   bool
	kurtar string
}

func parseArgs(a []string) args {
	var r args
	for i := 0; i < len(a); i++ {
		switch {
		case a[i] == "--yeni":
			r.yeni = true
		case a[i] == "--kurtar" && i+1 < len(a):
			i++
			r.kurtar = a[i]
		case strings.HasPrefix(a[i], "--"):
		case r.path == "" && a[i] != "":
			if p, err := filepath.Abs(a[i]); err == nil {
				r.path = longPath(p)
			} else {
				r.path = a[i]
			}
		}
	}
	return r
}

func main() {
	initLog()
	a := parseArgs(os.Args[1:])
	logf("başladı: sürüm %s, kip %s", version, runMode())

	unlock := globalLock("baslangic")
	live, orphans := scanSessions()
	if a.path != "" {
		if s := findByPath(live, a.path); s != nil && activate(s) {
			unlock()
			return
		}
	} else if !a.yeni && a.kurtar == "" && len(live) > 0 && activate(&live[0]) {
		unlock()
		return
	}
	if a.kurtar != "" { // çöken pencere kapanana kadar bekle
		for i := 0; i < 50 && isLive(filepath.Join(sessionsDir(), a.kurtar)); i++ {
			time.Sleep(100 * time.Millisecond)
		}
		_, orphans = scanSessions()
	}
	ses, err := newSession()
	if err != nil {
		unlock()
		logf("oturum açılamadı: %v", err)
		msgBox(0, t("Uygulama veri klasörüne yazılamıyor:\n", "Cannot write to the application data folder:\n")+appDir()+"\n\n"+errText(err), mbIconError)
		return
	}
	st := prepareStart(a, ses, orphans)
	unlock()

	runWindow(ses, st, len(live))
}
