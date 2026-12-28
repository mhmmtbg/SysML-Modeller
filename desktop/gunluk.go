//go:build windows

package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"sync"
	"time"
)

var logMu sync.Mutex

func logPath() string { return filepath.Join(appDir(), "gunluk.txt") }

func logf(f string, a ...interface{}) {
	logMu.Lock()
	defer logMu.Unlock()
	if st, err := os.Stat(logPath()); err == nil && st.Size() > 512*1024 {
		os.Rename(logPath(), filepath.Join(appDir(), "gunluk-onceki.txt"))
	}
	fh, err := os.OpenFile(logPath(), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer fh.Close()
	s := strings.ReplaceAll(fmt.Sprintf(f, a...), "\n", " | ")
	fmt.Fprintf(fh, "%s [%d] %s\r\n", time.Now().Format("2006-01-02 15:04:05"), os.Getpid(), s)
}

// WebView2 kitaplığı ölümcül hatada log.Fatal çağırır (sessizce kapanır);
// burada yakalanıp günlüğe ve kullanıcıya bildirilir.
type libLog struct{}

func (libLog) Write(p []byte) (int, error) {
	s := strings.TrimSpace(string(p))
	logf("webview2: %s", s)
	if strings.Contains(s, "failed with") {
		msgBox(0, t("Görüntüleme bileşeni (WebView2) başlatılamadı.\n\n", "The display component (WebView2) could not start.\n\n")+s+
			t("\n\nBilgisayarı yeniden başlatıp deneyin. Sorun sürerse uygulamanın HTML sürümünü Edge veya Chrome ile açabilirsiniz.",
				"\n\nRestart the computer and try again. If it persists, open the HTML version in Edge or Chrome."), mbIconError)
	}
	return len(p), nil
}

func initLog() {
	log.SetFlags(0)
	log.SetOutput(libLog{})
	if fh, err := os.OpenFile(filepath.Join(appDir(), "cokme.txt"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644); err == nil {
		debug.SetCrashOutput(fh, debug.CrashOptions{})
		fh.Close()
	}
}
