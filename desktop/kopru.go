//go:build windows

package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

// Sayfa ile kabuk arasındaki çağrılar: window.nativeX(...) → {id, method, params} → işlev → __nr(id, ok, sonuç).
// İşlevler sırayla ve arayüz iş parçacığının dışında çalışır; yavaş ağ klasörü pencereyi dondurmaz.

type rpcCall struct {
	ID     int               `json:"id"`
	Method string            `json:"method"`
	Params []json.RawMessage `json:"params"`
}

func arg[T any](p []json.RawMessage, i int) T {
	var v T
	if i < len(p) {
		json.Unmarshal(p[i], &v)
	}
	return v
}

type obj = map[string]interface{}

func initScript(cfg map[string]string) string {
	names := []string{}
	for k := range natives {
		names = append(names, k)
	}
	sort.Strings(names)
	return `(() => { if(window !== window.top || location.origin !== ` + toJSON(theApp.origin) + `) return;
const W = {}; let n = 0; const ext = window.chrome.webview;
Object.defineProperty(window, '__nr', {value:(id, ok, v) => { const p = W[id]; delete W[id]; if(p) p[ok ? 0 : 1](v); }});
for(const k of ` + toJSON(names) + `) window[k] = (...a) => new Promise((res, rej) => { W[++n] = [res, rej]; ext.postMessage(JSON.stringify({id:n, method:k, params:a})); });
/* sayfa ayarları (dil, tema, ad…) adres her açılışta değiştiği için dosyada saklanır */
try { if(!sessionStorage.getItem('ayar')){ const S = ` + toJSON(cfg) + `; for(let i = localStorage.length - 1; i >= 0; i--){ const k = localStorage.key(i); if(k.startsWith('sysml-') && !k.startsWith('sysml-modeler')) localStorage.removeItem(k); } for(const k in S) localStorage.setItem(k, S[k]); sessionStorage.setItem('ayar', '1'); } } catch(e){}
const P = Storage.prototype, set = P.setItem, rem = P.removeItem;
P.setItem = function(k, v){ set.call(this, k, v); if(this === localStorage) nativeSetting(String(k), String(v)); };
P.removeItem = function(k){ rem.call(this, k); if(this === localStorage) nativeSetting(String(k), null); };
})()`
}

func (a *app) onMessage(s string) {
	var c rpcCall
	if json.Unmarshal([]byte(s), &c) != nil || c.Method == "" {
		return
	}
	a.work <- c
}

func (a *app) worker() {
	for c := range a.work {
		var res interface{}
		err := errors.New("bilinmeyen işlev: " + c.Method)
		if f := natives[c.Method]; f != nil {
			res, err = f(a, c.Params)
		}
		if err != nil {
			logf("%s: %v", c.Method, err)
			a.eval("__nr(" + itoa(c.ID) + ",false," + toJSON(errText(err)) + ")")
		} else {
			a.eval("__nr(" + itoa(c.ID) + ",true," + toJSON(res) + ")")
		}
	}
}

func readText(path string) obj {
	b, err := os.ReadFile(path)
	if err != nil {
		return obj{"error": errText(err)}
	}
	res := obj{"text": string(b)}
	if st, err := os.Stat(path); err == nil {
		res["mtime"] = st.ModTime().UTC().Format(time.RFC3339Nano)
		res["size"] = st.Size()
	}
	return res
}

type native = func(a *app, p []json.RawMessage) (interface{}, error)

var natives map[string]native

func init() {
	natives = map[string]native{
		// Açılış bilgisi: ilk yüklemede açılacak model, sonraki yüklemelerde (görüntüleyici çöktüyse) oturumun kendisi
		"nativeInfo": func(a *app, p []json.RawMessage) (interface{}, error) {
			var st startInfo
			if a.start != nil {
				st, a.start = *a.start, nil
			} else if b, err := os.ReadFile(filepath.Join(a.ses.dir, "model.sysml")); err == nil {
				st = startInfo{Autosave: string(b), LastPath: a.ses.info.Path, Dirty: a.ses.info.Dirty}
			}
			wv, _ := webviewloader.GetInstalledVersion()
			res := obj{}
			b, _ := json.Marshal(st)
			json.Unmarshal(b, &res)
			res["shell"] = obj{"version": version, "mode": runMode(), "webview": wv, "dir": appDir()}
			return res, nil
		},
		"nativeReady": func(a *app, p []json.RawMessage) (interface{}, error) {
			a.post(func() { a.ready = true })
			return nil, nil
		},
		"nativeAutosave": func(a *app, p []json.RawMessage) (interface{}, error) {
			return nil, a.ses.autosave([]byte(arg[string](p, 0)), arg[string](p, 1), arg[bool](p, 2))
		},
		"nativeWrite": func(a *app, p []json.RawMessage) (interface{}, error) {
			return nil, writeSafe(arg[string](p, 0), []byte(arg[string](p, 1)))
		},
		"nativeRead": func(a *app, p []json.RawMessage) (interface{}, error) { return readText(arg[string](p, 0)), nil },
		"nativeStat": func(a *app, p []json.RawMessage) (interface{}, error) {
			st, err := os.Stat(arg[string](p, 0))
			if err != nil {
				return obj{"error": errText(err)}, nil
			}
			return obj{"mtime": st.ModTime().UTC().Format(time.RFC3339Nano), "size": st.Size()}, nil
		},
		"nativeWho": func(a *app, p []json.RawMessage) (interface{}, error) {
			h, _ := os.Hostname()
			return obj{"user": os.Getenv("USERNAME"), "host": h}, nil
		},

		// Ağ klasöründe ekip çalışması: <dosya>.lock
		"nativeLockGet": func(a *app, p []json.RawMessage) (interface{}, error) {
			l := arg[string](p, 0) + ".lock"
			b, err := os.ReadFile(l)
			if err != nil {
				return nil, nil
			}
			res := obj{}
			if json.Unmarshal(b, &res) != nil {
				res = obj{"user": "?"}
			}
			if st, err := os.Stat(l); err == nil {
				res["mtime"] = st.ModTime().UTC().Format(time.RFC3339)
			}
			return res, nil
		},
		"nativeLockSet": func(a *app, p []json.RawMessage) (interface{}, error) {
			path := arg[string](p, 0)
			h, _ := os.Hostname()
			b, _ := json.Marshal(map[string]string{"user": arg[string](p, 1), "winUser": os.Getenv("USERNAME"), "host": h, "time": time.Now().UTC().Format(time.RFC3339), "note": arg[string](p, 2)})
			if err := os.WriteFile(path+".lock", b, 0o644); err != nil {
				return nil, err
			}
			a.post(func() { a.locks[path] = true })
			return nil, nil
		},
		"nativeLockClear": func(a *app, p []json.RawMessage) (interface{}, error) {
			path := arg[string](p, 0)
			a.post(func() { delete(a.locks, path) })
			if err := os.Remove(path + ".lock"); err != nil && !os.IsNotExist(err) {
				return nil, err
			}
			return nil, nil
		},

		"nativeBackup": func(a *app, p []json.RawMessage) (interface{}, error) {
			path := arg[string](p, 0)
			if path == "" {
				return obj{"error": "dosya yolu yok"}, nil
			}
			f, err := writeBackup(path, []byte(arg[string](p, 1)), arg[int](p, 2))
			if err != nil {
				return obj{"error": errText(err)}, nil
			}
			return obj{"path": f}, nil
		},
		"nativeBackupList": func(a *app, p []json.RawMessage) (interface{}, error) { return backupList(arg[string](p, 0)), nil },

		"nativeSetTitle": func(a *app, p []json.RawMessage) (interface{}, error) {
			s := arg[string](p, 0)
			a.post(func() { a.setTitle(s) })
			return nil, nil
		},
		"nativeSetting": func(a *app, p []json.RawMessage) (interface{}, error) {
			k, v := arg[string](p, 0), arg[*string](p, 1)
			setSetting(k, v)
			if k == "sysml-theme" {
				a.post(func() { a.setDark(v != nil && *v == "dark") })
			}
			return nil, nil
		},
		"nativeLog": func(a *app, p []json.RawMessage) (interface{}, error) {
			s := arg[string](p, 0)
			if len(s) > 4000 {
				s = s[:4000]
			}
			logf("sayfa: %s", s)
			return nil, nil
		},

		// Son dosyalar ve pencereler
		"nativeRecent": func(a *app, p []json.RawMessage) (interface{}, error) {
			if f := arg[string](p, 0); f != "" {
				addRecent(f)
			}
			r := loadState().Recent
			if r == nil {
				r = []string{}
			}
			return r, nil
		},
		"nativeRecentRemove": func(a *app, p []json.RawMessage) (interface{}, error) {
			f := arg[string](p, 0)
			updateState(func(s *state) {
				out := []string{}
				for _, x := range s.Recent {
					if f != "" && !strings.EqualFold(x, f) {
						out = append(out, x)
					}
				}
				s.Recent = out
			})
			return nil, nil
		},
		// Dosya başka bir pencerede açıksa o pencereyi öne getirir
		"nativeActivate": func(a *app, p []json.RawMessage) (interface{}, error) {
			live, _ := scanSessions()
			for i := range live {
				if live[i].id != a.ses.id && samePath(live[i].info.Path, arg[string](p, 0)) {
					return activate(&live[i]), nil
				}
			}
			return false, nil
		},
		"nativeNewWindow": func(a *app, p []json.RawMessage) (interface{}, error) {
			exe, err := os.Executable()
			if err != nil {
				return nil, err
			}
			args := []string{"--yeni"}
			if f := arg[string](p, 0); f != "" {
				args = append(args, f)
			}
			return nil, exec.Command(exe, args...).Start()
		},
		"nativeReveal": func(a *app, p []json.RawMessage) (interface{}, error) {
			f := arg[string](p, 0)
			if f == "" {
				return nil, windows.ShellExecute(0, strPtr("open"), strPtr(appDir()), nil, nil, 1)
			}
			if _, err := os.Stat(f); err != nil {
				return nil, err
			}
			return nil, windows.ShellExecute(0, strPtr("open"), strPtr("explorer.exe"), strPtr(`/select,"`+f+`"`), nil, 1)
		},
		"nativeCloseReply": func(a *app, p []json.RawMessage) (interface{}, error) {
			ph, d, n := arg[int](p, 0), arg[bool](p, 1), arg[string](p, 2)
			a.post(func() { a.closeReply(ph, d, n) })
			return nil, nil
		},

		// Dosya diyaloğu arayüz iş parçacığında açılır; sonuç window.__ncb ile döner
		"nativeDialog": func(a *app, p []json.RawMessage) (interface{}, error) {
			id, kind, name, filter, data, isB64 := arg[int](p, 0), arg[string](p, 1), arg[string](p, 2), arg[string](p, 3), arg[string](p, 4), arg[bool](p, 5)
			a.post(func() {
				path := fileDialog(a.hwnd, kind != "open", name, filter)
				go func() {
					a.eval("window.__ncb(" + itoa(id) + "," + toJSON(dialogResult(kind, path, data, isB64)) + ")")
				}()
			})
			return nil, nil
		},
	}
}

func dialogResult(kind, path, data string, isB64 bool) obj {
	res := obj{}
	if path == "" {
		return res
	}
	if kind == "open" {
		b, err := os.ReadFile(path)
		if err != nil {
			res["error"] = errText(err)
			return res
		}
		res["path"] = path
		if isB64 {
			res["b64"] = base64.StdEncoding.EncodeToString(b)
		} else {
			res["text"] = string(b)
		}
		return res
	}
	b, err := []byte(data), error(nil)
	if isB64 {
		b, err = base64.StdEncoding.DecodeString(data)
	}
	if err == nil {
		err = writeSafe(path, b)
	}
	if err != nil {
		logf("kaydedilemedi: %v", err)
		res["error"] = errText(err)
		return res
	}
	res["path"] = path
	return res
}
