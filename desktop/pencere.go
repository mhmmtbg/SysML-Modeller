//go:build windows

package main

import (
	"encoding/json"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

var (
	user32               = windows.NewLazySystemDLL("user32.dll")
	pMessageBox          = user32.NewProc("MessageBoxW")
	pRegisterClassEx     = user32.NewProc("RegisterClassExW")
	pCreateWindowEx      = user32.NewProc("CreateWindowExW")
	pDefWindowProc       = user32.NewProc("DefWindowProcW")
	pDestroyWindow       = user32.NewProc("DestroyWindow")
	pShowWindow          = user32.NewProc("ShowWindow")
	pUpdateWindow        = user32.NewProc("UpdateWindow")
	pGetMessage          = user32.NewProc("GetMessageW")
	pTranslateMessage    = user32.NewProc("TranslateMessage")
	pDispatchMessage     = user32.NewProc("DispatchMessageW")
	pPostMessage         = user32.NewProc("PostMessageW")
	pPostQuitMessage     = user32.NewProc("PostQuitMessage")
	pSetWindowText       = user32.NewProc("SetWindowTextW")
	pSetWindowPos        = user32.NewProc("SetWindowPos")
	pGetWindowPlacement  = user32.NewProc("GetWindowPlacement")
	pIsIconic            = user32.NewProc("IsIconic")
	pIsWindow            = user32.NewProc("IsWindow")
	pSetForegroundWindow = user32.NewProc("SetForegroundWindow")
	pMonitorFromRect     = user32.NewProc("MonitorFromRect")
	pGetMonitorInfo      = user32.NewProc("GetMonitorInfoW")
	pGetDpiForSystem     = user32.NewProc("GetDpiForSystem")
	pLoadImage           = user32.NewProc("LoadImageW")
	pLoadCursor          = user32.NewProc("LoadCursorW")
	pSetTimer            = user32.NewProc("SetTimer")
	pKillTimer           = user32.NewProc("KillTimer")
	gdi32                = windows.NewLazySystemDLL("gdi32.dll")
	pCreateSolidBrush    = gdi32.NewProc("CreateSolidBrush")
	dwmapi               = windows.NewLazySystemDLL("dwmapi.dll")
	pDwmSetAttr          = dwmapi.NewProc("DwmSetWindowAttribute")
	shell32              = windows.NewLazySystemDLL("shell32.dll")
	pSHAddToRecentDocs   = shell32.NewProc("SHAddToRecentDocs")
	pSetAppUserModelID   = shell32.NewProc("SetCurrentProcessExplicitAppUserModelID")
)

const (
	mbIconError    = 0x10
	mbIconQuestion = 0x20
	mbIconWarning  = 0x30
	mbYesNoCancel  = 0x3
	mbYesNo        = 0x4
	idYes          = 6
	idNo           = 7

	wmDestroy       = 0x2
	wmMove          = 0x3
	wmSize          = 0x5
	wmActivate      = 0x6
	wmClose         = 0x10
	wmGetMinMaxInfo = 0x24
	wmTimer         = 0x113
	wmMoving        = 0x216
	wmDpiChanged    = 0x2E0
	wmPost          = 0x8000 + 1

	timerClose = 1
)

type rect struct{ L, T, R, B int32 }
type point struct{ X, Y int32 }
type winMsg struct {
	Hwnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      point
	Priv    uint32
}
type wndClassEx struct {
	Size, Style                        uint32
	WndProc                            uintptr
	ClsExtra, WndExtra                 int32
	Instance, Icon, Cursor, Background uintptr
	MenuName, ClassName                *uint16
	IconSm                             uintptr
}
type windowPlacement struct {
	Length, Flags, ShowCmd uint32
	Min, Max               point
	Normal                 rect
}
type monitorInfo struct {
	Size          uint32
	Monitor, Work rect
	Flags         uint32
}
type minMaxInfo struct{ Reserved, MaxSize, MaxPos, MinTrack, MaxTrack point }

type app struct {
	hwnd    uintptr
	ch      *edge.Chromium
	wv      uintptr // ICoreWebView2
	origin  string
	ses     *session
	start   *startInfo // yalnız ilk yüklemede verilir
	ready   bool
	closing bool
	closeQ  bool // kapanış yanıtı bekleniyor

	mu      sync.Mutex
	queue   []func()
	work    chan rpcCall
	locks   map[string]bool
	reloads int32
}

var theApp *app

func msgBox(owner uintptr, text string, flags uintptr) int {
	r, _, _ := pMessageBox.Call(owner, uintptr(unsafe.Pointer(strPtr(text))), uintptr(unsafe.Pointer(strPtr(appName))), flags)
	return int(r)
}

// Var olan pencereyi öne getirir
func activate(s *session) bool {
	h := uintptr(s.info.Hwnd)
	if h == 0 {
		return false
	}
	if r, _, _ := pIsWindow.Call(h); r == 0 {
		return false
	}
	if r, _, _ := pIsIconic.Call(h); r != 0 {
		pShowWindow.Call(h, 9)
	}
	pSetForegroundWindow.Call(h)
	return true
}

func shAddRecent(p string) {
	if q := strPtr(p); q != nil {
		pSHAddToRecentDocs.Call(3, uintptr(unsafe.Pointer(q)))
	}
}

func sysDPI() int32 {
	if pGetDpiForSystem.Find() == nil {
		if r, _, _ := pGetDpiForSystem.Call(); r != 0 {
			return int32(r)
		}
	}
	return 96
}

func workArea(r *rect, flag uintptr) (rect, bool) {
	h, _, _ := pMonitorFromRect.Call(uintptr(unsafe.Pointer(r)), flag)
	if h == 0 {
		return rect{}, false
	}
	var mi monitorInfo
	mi.Size = uint32(unsafe.Sizeof(mi))
	pGetMonitorInfo.Call(h, uintptr(unsafe.Pointer(&mi)))
	return mi.Work, true
}

// Kayıtlı yer hâlâ bir ekrandaysa kullanılır; yoksa ekrana sığacak biçimde ortalanır
func startRect(p *winPos, others int) (rect, bool) {
	if p != nil && p.W >= 400 && p.H >= 300 {
		o := int32(others) * 32
		r := rect{p.X + o, p.Y + o, p.X + o + p.W, p.Y + o + p.H}
		title := rect{r.L + 40, r.T, r.R - 40, r.T + 32} // başlık çubuğu görünür olmalı
		if _, ok := workArea(&title, 0); ok {
			return r, p.Max && others == 0
		}
	}
	w, _ := workArea(&rect{0, 0, 1, 1}, 1)
	d := sysDPI()
	cw, chh := min(1440*d/96, (w.R-w.L)*95/100), min(900*d/96, (w.B-w.T)*95/100)
	x, y := w.L+(w.R-w.L-cw)/2, w.T+(w.B-w.T-chh)/2
	return rect{x, y, x + cw, y + chh}, false
}

func wndProc(h, m, wp, lp uintptr) uintptr {
	a := theApp
	if a != nil && a.hwnd == h {
		switch m {
		case wmPost:
			a.drain()
			return 0
		case wmMove, wmMoving:
			a.ch.NotifyParentWindowPositionChanged()
		case wmSize:
			a.ch.Resize()
		case wmActivate:
			if wp&0xFFFF != 0 && a.ready {
				a.ch.Focus()
			}
		case wmGetMinMaxInfo:
			d := sysDPI()
			(*minMaxInfo)(ptr(lp)).MinTrack = point{800 * d / 96, 520 * d / 96}
			return 0
		case wmDpiChanged: // pencere farklı ölçekli ekrana taşındı
			r := (*rect)(ptr(lp))
			pSetWindowPos.Call(h, 0, uintptr(r.L), uintptr(r.T), uintptr(r.R-r.L), uintptr(r.B-r.T), 0x14)
			return 0
		case wmTimer:
			if wp == timerClose {
				pKillTimer.Call(h, timerClose)
				a.closeTimeout()
			}
			return 0
		case wmClose:
			a.requestClose()
			return 0
		case wmDestroy:
			pPostQuitMessage.Call(0)
			return 0
		}
	}
	r, _, _ := pDefWindowProc.Call(h, m, wp, lp)
	return r
}

// İşletim sisteminden tamsayı olarak gelen adres
func ptr(u uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&u)) }

// post: işlevi arayüz iş parçacığında çalıştırır (açık bir iletişim kutusu varken de)
func (a *app) post(f func()) {
	a.mu.Lock()
	a.queue = append(a.queue, f)
	a.mu.Unlock()
	pPostMessage.Call(a.hwnd, wmPost, 0, 0)
}

func (a *app) drain() {
	for {
		a.mu.Lock()
		if len(a.queue) == 0 {
			a.mu.Unlock()
			return
		}
		f := a.queue[0]
		a.queue = a.queue[1:]
		a.mu.Unlock()
		f()
	}
}

func (a *app) eval(js string) { a.post(func() { a.ch.Eval(js) }) }

func (a *app) setTitle(s string) {
	p, err := windows.UTF16PtrFromString(strings.ReplaceAll(s, "\x00", ""))
	if err == nil {
		pSetWindowText.Call(a.hwnd, uintptr(unsafe.Pointer(p)))
	}
}

func (a *app) setDark(on bool) {
	v := int32(0)
	if on {
		v = 1
	}
	pDwmSetAttr.Call(a.hwnd, 20, uintptr(unsafe.Pointer(&v)), 4)
}

func (a *app) savePlacement() {
	var p windowPlacement
	p.Length = uint32(unsafe.Sizeof(p))
	if r, _, _ := pGetWindowPlacement.Call(a.hwnd, uintptr(unsafe.Pointer(&p))); r == 0 {
		return
	}
	n := p.Normal
	updateState(func(s *state) {
		s.Win = &winPos{n.L, n.T, n.R - n.L, n.B - n.T, p.ShowCmd == 3 || (p.ShowCmd == 2 && p.Flags&2 != 0)}
	})
}

// ---- kapanış ----
// 1) sayfa bekleyen otomatik kaydı yazar ve kaydedilmemiş değişiklik olup olmadığını bildirir
// 2) varsa Evet / Hayır / İptal sorulur
// 3) sayfa yanıt vermezse zorla kapatma önerilir; oturum kurtarılmak üzere bırakılır
func (a *app) requestClose() {
	if a.closing {
		return
	}
	if !a.ready {
		a.finish(true)
		return
	}
	a.closing, a.closeQ = true, true
	pSetTimer.Call(a.hwnd, timerClose, 5000, 0)
	a.ch.Eval("window.__closeReq ? window.__closeReq() : nativeCloseReply(1, false, '')")
}

func (a *app) closeTimeout() {
	if !a.closeQ {
		return
	}
	a.closeQ = false
	if msgBox(a.hwnd, t("Uygulama yanıt vermiyor (açık bir onay penceresi veya uzun süren bir işlem olabilir).\n\nYine de kapatılsın mı? Otomatik kayıttaki son durum bir sonraki açılışta kurtarılır.",
		"The application is not responding (there may be an open prompt or a long operation).\n\nClose anyway? The last autosaved state will be recovered at the next start."), mbYesNo|mbIconWarning) == idYes {
		logf("yanıt vermeden kapatıldı")
		a.finish(true)
		return
	}
	a.closing = false
}

func (a *app) closeReply(phase int, dirty bool, name string) {
	if !a.closing {
		return
	}
	pKillTimer.Call(a.hwnd, timerClose)
	a.closeQ = false
	if !dirty {
		a.finish(false)
		return
	}
	if phase == 2 { // kaydetme iptal edildi veya başarısız
		a.closing = false
		return
	}
	switch msgBox(a.hwnd, t("“"+name+"” içindeki değişiklikler kaydedilsin mi?", "Save the changes to “"+name+"”?"), mbYesNoCancel|mbIconQuestion) {
	case idYes:
		a.ch.Eval("window.__closeSave()")
	case idNo:
		a.finish(false)
	default:
		a.closing = false
	}
}

func (a *app) finish(keep bool) {
	a.savePlacement()
	for p := range a.locks {
		os.Remove(p + ".lock")
	}
	if !keep {
		p := a.ses.info.Path
		updateState(func(s *state) { s.LastPath = p })
		a.ses.remove()
	}
	a.closing = true
	pDestroyWindow.Call(a.hwnd)
}

// ---- WebView2'nin kitaplıkta açılmamış olayları (COM vtable sırası SDK'daki ICoreWebView2 ile aynıdır) ----
type comHandler struct {
	vtbl *[4]uintptr
	fn   func(args uintptr)
}

var (
	handlerVtbl [4]uintptr
	handlerOnce sync.Once
	handlers    []*comHandler // COM tarafı işaretçi tutar; çöp toplayıcı bırakmasın
)

func comCall(obj uintptr, slot int, a ...uintptr) uintptr {
	vt := *(*uintptr)(ptr(obj))
	fn := *(*uintptr)(ptr(vt + uintptr(slot)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{obj}, a...)...)
	return r
}

func comString(obj uintptr, slot int) string {
	p := new(*uint16)
	comCall(obj, slot, uintptr(unsafe.Pointer(p)))
	if *p == nil {
		return ""
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(*p))
	return windows.UTF16PtrToString(*p)
}

func (a *app) on(slot int, fn func(args uintptr)) {
	handlerOnce.Do(func() {
		handlerVtbl = [4]uintptr{
			windows.NewCallback(func(this, iid, out uintptr) uintptr {
				*(*uintptr)(ptr(out)) = this
				return 0
			}),
			windows.NewCallback(func(this uintptr) uintptr { return 1 }),
			windows.NewCallback(func(this uintptr) uintptr { return 1 }),
			windows.NewCallback(func(this, sender, args uintptr) uintptr {
				(*comHandler)(ptr(this)).fn(args)
				return 0
			}),
		}
	})
	h := &comHandler{&handlerVtbl, fn}
	handlers = append(handlers, h)
	token := new(int64)
	if r := comCall(a.wv, slot, uintptr(unsafe.Pointer(h)), uintptr(unsafe.Pointer(token))); int32(r) < 0 {
		logf("WebView2 olayı %d bağlanamadı: 0x%x", slot, uint32(r))
	}
}

const (
	slotCtlGetWebView   = 25 // ICoreWebView2Controller
	slotNavStarting     = 7
	slotProcessFailed   = 25
	slotNewWindow       = 44
	processBrowserGone  = 0
	processRendererGone = 1
)

func (a *app) hookEvents() {
	wv := new(uintptr)
	comCall(uintptr(unsafe.Pointer(a.ch.GetController())), slotCtlGetWebView, uintptr(unsafe.Pointer(wv)))
	a.wv = *wv
	if a.wv == 0 {
		logf("ICoreWebView2 alınamadı; ek korumalar kapalı")
		return
	}
	// Yalnız uygulamanın kendi sayfası yüklenir (sürüklenen dosya veya bağlantı modeli ekrandan silmesin,
	// yabancı sayfa dosya işlevlerine erişmesin)
	a.on(slotNavStarting, func(args uintptr) {
		u := comString(args, 3)
		if u == a.origin+"/" || strings.HasPrefix(u, a.origin+"/#") || strings.HasPrefix(u, "about:") {
			return
		}
		comCall(args, 8, 1)
		openExternal(u)
	})
	a.on(slotNewWindow, func(args uintptr) {
		u := comString(args, 3)
		comCall(args, 6, 1)
		openExternal(u)
	})
	a.on(slotProcessFailed, func(args uintptr) {
		kind := new(int32)
		comCall(args, 3, uintptr(unsafe.Pointer(kind)))
		logf("WebView2 süreci durdu: tür %d", *kind)
		if *kind == processRendererGone && atomic.AddInt32(&a.reloads, 1) <= 3 {
			// otomatik kayıttan kaldığı yerden devam eder
			a.post(func() { a.closing = false; a.ch.Navigate(a.origin + "/") })
			return
		}
		if *kind == processRendererGone || *kind == processBrowserGone {
			a.post(func() {
				if exe, err := os.Executable(); err == nil {
					exec.Command(exe, "--kurtar", a.ses.id).Start()
				}
				a.finish(true)
			})
		}
	})
}

func openExternal(u string) {
	if strings.HasPrefix(u, "https://") || strings.HasPrefix(u, "http://") {
		windows.ShellExecute(0, strPtr("open"), strPtr(u), nil, nil, 1)
	}
}

// ---- pencerenin yaşamı ----
func runWindow(ses *session, st startInfo, others int) {
	pSetAppUserModelID.Call(uintptr(unsafe.Pointer(strPtr("mhmmtbg.SysMLModelleyici"))))
	// Kurulum programı uygulama açıkken dosya değiştirmesin diye bu adı denetler
	windows.CreateMutex(nil, false, strPtr("SysMLModelleyici-acik"))

	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		logf("WebView2 yok: %v", err)
		msgBox(0, t("Microsoft Edge WebView2 bileşeni bu bilgisayarda bulunamadı.\n\nWindows 10/11'de normalde yüklü gelir. Bilgi işlem biriminizden “WebView2 Runtime” kurulmasını isteyin veya uygulamanın HTML sürümünü Edge / Chrome ile açın.",
			"The Microsoft Edge WebView2 component was not found on this computer.\n\nIt normally comes with Windows 10/11. Ask your IT department to install the “WebView2 Runtime”, or open the HTML version in Edge / Chrome."), mbIconError)
		if !st.Dirty {
			ses.remove()
		}
		return
	}

	// Uygulama yalnız bu bilgisayardan erişilen yerel bir adresten sunulur
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		logf("yerel sunucu: %v", err)
		msgBox(0, t("Yerel sunucu başlatılamadı: ", "Could not start the local server: ")+err.Error(), mbIconError)
		return
	}
	host := ln.Addr().String()
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != host || r.URL.Path != "/" || r.Method != http.MethodGet { // DNS yeniden bağlama ve başka yollar
			http.NotFound(w, r)
			return
		}
		h := w.Header()
		h.Set("Content-Type", "text/html; charset=utf-8")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Frame-Options", "DENY")
		h.Set("X-Content-Type-Options", "nosniff")
		w.Write(appHTML)
	}))

	a := &app{ch: edge.NewChromium(), origin: "http://" + host, ses: ses, start: &st, work: make(chan rpcCall, 1024), locks: map[string]bool{}}
	theApp = a
	cfg := loadSettings()
	dark := cfg["sysml-theme"] == "dark"

	var inst windows.Handle
	windows.GetModuleHandleEx(0, nil, &inst)
	icon := func(px uintptr) uintptr {
		h, _, _ := pLoadImage.Call(uintptr(inst), 1, 1, px, px, 0)
		return h
	}
	d := uintptr(sysDPI())
	cur, _, _ := pLoadCursor.Call(0, 32512)
	bg := uintptr(0xFFFFFF)
	if dark {
		bg = 0x2A241E
	}
	brush, _, _ := pCreateSolidBrush.Call(bg)
	cls := strPtr("SysMLModelleyici")
	wc := wndClassEx{WndProc: windows.NewCallback(wndProc), Instance: uintptr(inst), Icon: icon(32 * d / 96), IconSm: icon(16 * d / 96), Cursor: cur, Background: brush, ClassName: cls}
	wc.Size = uint32(unsafe.Sizeof(wc))
	pRegisterClassEx.Call(uintptr(unsafe.Pointer(&wc)))
	r, max := startRect(loadState().Win, others)
	a.hwnd, _, _ = pCreateWindowEx.Call(0, uintptr(unsafe.Pointer(cls)), uintptr(unsafe.Pointer(strPtr(appName))), 0x02CF0000, // WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN
		uintptr(r.L), uintptr(r.T), uintptr(r.R-r.L), uintptr(r.B-r.T), 0, 0, uintptr(inst), 0)
	if a.hwnd == 0 {
		logf("pencere oluşturulamadı")
		return
	}
	a.setDark(dark)
	show := uintptr(1)
	if max {
		show = 3
	}
	pShowWindow.Call(a.hwnd, show)
	pUpdateWindow.Call(a.hwnd)
	ses.info.Hwnd = uint64(a.hwnd)
	ses.saveInfo()

	a.ch.DataPath = appDir() + `\WebView2`
	a.ch.MessageCallback = a.onMessage
	a.ch.SetPermission(edge.CoreWebView2PermissionKindClipboardRead, edge.CoreWebView2PermissionStateAllow)
	if !a.ch.Embed(a.hwnd) {
		logf("WebView2 gömülemedi")
		msgBox(a.hwnd, t("Görüntüleme bileşeni (WebView2) başlatılamadı. Ayrıntı: ", "The display component (WebView2) could not start. Details: ")+logPath(), mbIconError)
		a.finish(true)
		return
	}
	if s, err := a.ch.GetSettings(); err == nil {
		s.PutAreDevToolsEnabled(false)
		s.PutAreDefaultContextMenusEnabled(false)
		// F5 / Ctrl+R sayfayı yenileyip geri alma geçmişini siler; tarayıcı kısayolları kapatılır
		s.PutAreBrowserAcceleratorKeysEnabled(false)
		s.PutIsSwipeNavigationEnabled(false)
		s.PutIsStatusBarEnabled(false)
	}
	a.ch.Resize()
	a.hookEvents()
	a.ch.Init(initScript(cfg))
	go a.worker()
	a.ch.Navigate(a.origin + "/")
	a.ch.Focus()

	var m winMsg
	for {
		r, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&m)))
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	logf("kapandı")
}

func itoa(i int) string { return strconv.Itoa(i) }

func toJSON(v interface{}) string {
	b, err := json.Marshal(v)
	if err != nil {
		return "null"
	}
	return string(b)
}
