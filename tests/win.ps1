# Windows arayüz denemesi yardımcıları: pencere bul, düğmeye bas, ekran görüntüsü al (tests/windows.js çağırır)
param([string]$is, [string]$a = '', [string]$b = '')
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class U {
  public delegate bool E(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(E e, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r);
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rr, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern IntPtr GetWindowDpiAwarenessContext(IntPtr h);
  [DllImport("user32.dll")] public static extern bool AreDpiAwarenessContextsEqual(IntPtr a, IntPtr b);
  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, E e, IntPtr l);
  public static List<string> List(string cls) { var o = new List<string>(); EnumWindows((h, l) => { var c = new StringBuilder(200); GetClassName(h, c, 200); if (IsWindowVisible(h) && c.ToString() == cls) { var t = new StringBuilder(500); GetWindowText(h, t, 500); uint p; GetWindowThreadProcessId(h, out p); o.Add(h.ToInt64() + "|" + p + "|" + t); } return true; }, IntPtr.Zero); return o; }
  public static string Kids(IntPtr p) { var o = new StringBuilder(); EnumChildWindows(p, (h, l) => { var t = new StringBuilder(500); GetWindowText(h, t, 500); if (t.Length > 0) o.Append(t + " ¦ "); return true; }, IntPtr.Zero); return o.ToString(); }
}
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
switch ($is) {
  'pencereler' { [U]::List('SysMLModelleyici') }
  'kutular' { [U]::List('#32770') | ForEach-Object { $_ + '|' + [U]::Kids([IntPtr][int64]($_ -split '\|')[0]) } }
  'kapat' { [void][U]::PostMessage([IntPtr][int64]$a, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
  'komut' { [void][U]::PostMessage([IntPtr][int64]$a, 0x111, [IntPtr][int]$b, [IntPtr]::Zero) }
  'yaz' { $h = [IntPtr][int64]$a; [void][U]::SetForegroundWindow($h); Start-Sleep -Milliseconds 400; [Windows.Forms.SendKeys]::SendWait('^a'); [Windows.Forms.SendKeys]::SendWait($b + '{ENTER}') }
  'tus' { $h = [IntPtr][int64]$a; [void][U]::SetForegroundWindow($h); Start-Sleep -Milliseconds 400; [Windows.Forms.SendKeys]::SendWait($b) }
  'tasi' { $n = $b -split ','; [void][U]::MoveWindow([IntPtr][int64]$a, $n[0], $n[1], $n[2], $n[3], $true) }
  'yer' { $r = New-Object U+R; [void][U]::GetWindowRect([IntPtr][int64]$a, [ref]$r); "$($r.L),$($r.T),$($r.Rr - $r.L),$($r.B - $r.T)" }
  'dpi' { [U]::AreDpiAwarenessContextsEqual([U]::GetWindowDpiAwarenessContext([IntPtr][int64]$a), [IntPtr](-4)) }
  'on' { [U]::GetForegroundWindow().ToInt64() }
  'ekran' { $s = [Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object Drawing.Bitmap $s.Width, $s.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($s.Left, $s.Top, 0, 0, $i.Size); $i.Save($a) }
}
