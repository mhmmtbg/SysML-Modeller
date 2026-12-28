; SysML Modelleyici kurulum betiği (Inno Setup 6). Derleme: python tools/paket.py --kurulum
; Varsayılan: yalnız geçerli kullanıcı, yönetici yetkisi istemez. İsteyen "tüm kullanıcılar"ı seçebilir (yönetici).
; Sessiz kurulum: SysMLModelleyici-Kurulum-X.Y.Z.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
#ifndef Surum
  #error "Sürüm verilmedi (/DSurum=...)"
#endif
#define Ad "SysML Modelleyici"
#define Exe "SysMLModelleyici.exe"

[Setup]
AppId={{6E4C6C0F-2B0B-4B7E-9C39-5B1D0F6A5A58}
AppName={#Ad}
AppVersion={#Surum}
AppVerName={#Ad} {#Surum}
AppPublisher=Muhammet Bağ
AppPublisherURL=https://github.com/mhmmtbg/SysML-Modeller
VersionInfoVersion={#Surum}
VersionInfoDescription={#Ad} kurulumu
DefaultDirName={autopf}\{#Ad}
DefaultGroupName={#Ad}
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist
OutputBaseFilename=SysMLModelleyici-Kurulum-{#Surum}
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#Ad}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ChangesAssociations=yes
; Açık pencere varken dosya değiştirilmez; kaydedilmemiş iş zorla kapatılmaz
AppMutex=SysMLModelleyici-acik
CloseApplications=no
SetupLogging=yes
ShowLanguageDialog=auto

[Languages]
Name: "tr"; MessagesFile: "compiler:Languages\Turkish.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
tr.Iliskilendir=.sysml model dosyalarını bu uygulamayla aç
en.Iliskilendir=Open .sysml model files with this application
tr.ModelTuru=SysML modeli
en.ModelTuru=SysML model
tr.Kilavuz=Kullanım Kılavuzu
en.Kilavuz=User Guide (Turkish)
tr.WebViewYok=Bu bilgisayarda Microsoft Edge WebView2 bileşeni bulunamadı. Uygulama kurulur, ancak bu bileşen kurulana kadar açılmaz (Windows 10/11'de normalde yüklü gelir). Bilgi işlem biriminizden “WebView2 Runtime” kurulmasını isteyebilirsiniz.%n%nKuruluma devam edilsin mi?
en.WebViewYok=The Microsoft Edge WebView2 component was not found on this computer. The application will be installed but will not start until that component is present (it normally comes with Windows 10/11). You can ask your IT department to install the “WebView2 Runtime”.%n%nContinue with setup?
tr.VeriSil=Uygulama ayarları, son dosyalar listesi ve kurtarma kayıtları da silinsin mi?%n%nKendi kaydettiğiniz model dosyalarına ve yanlarındaki .yedek klasörlerine dokunulmaz.
en.VeriSil=Also delete the application settings, recent files list and recovery data?%n%nThe model files you saved and the .yedek folders next to them are not touched.

[Tasks]
Name: "masaustu"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "iliski"; Description: "{cm:Iliskilendir}"

[Files]
Source: "..\dist\{#Exe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\Kullanim-Kilavuzu.html"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\{#Ad}"; Filename: "{app}\{#Exe}"; AppUserModelID: "mhmmtbg.SysMLModelleyici"
Name: "{autoprograms}\{#Ad} — {cm:Kilavuz}"; Filename: "{app}\Kullanim-Kilavuzu.html"
Name: "{autodesktop}\{#Ad}"; Filename: "{app}\{#Exe}"; AppUserModelID: "mhmmtbg.SysMLModelleyici"; Tasks: masaustu

[Registry]
Root: HKA; Subkey: "Software\Classes\SysMLModelleyici.Model"; ValueType: string; ValueData: "{cm:ModelTuru}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\SysMLModelleyici.Model\DefaultIcon"; ValueType: string; ValueData: "{app}\{#Exe},0"
Root: HKA; Subkey: "Software\Classes\SysMLModelleyici.Model\shell\open\command"; ValueType: string; ValueData: """{app}\{#Exe}"" ""%1"""
Root: HKA; Subkey: "Software\Classes\.sysml\OpenWithProgids"; ValueType: string; ValueName: "SysMLModelleyici.Model"; ValueData: ""; Flags: uninsdeletevalue uninsdeletekeyifempty
Root: HKA; Subkey: "Software\Classes\.sysml"; ValueType: string; ValueData: "SysMLModelleyici.Model"; Flags: uninsdeletevalue uninsdeletekeyifempty; Tasks: iliski
Root: HKA; Subkey: "Software\Classes\Applications\{#Exe}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "{#Ad}"; Flags: uninsdeletekey
Root: HKA; Subkey: "Software\Classes\Applications\{#Exe}\shell\open\command"; ValueType: string; ValueData: """{app}\{#Exe}"" ""%1"""
Root: HKA; Subkey: "Software\Classes\Applications\{#Exe}\SupportedTypes"; ValueType: string; ValueName: ".sysml"; ValueData: ""
Root: HKA; Subkey: "Software\Classes\Applications\{#Exe}\SupportedTypes"; ValueType: string; ValueName: ".json"; ValueData: ""
Root: HKA; Subkey: "Software\Microsoft\Windows\CurrentVersion\App Paths\{#Exe}"; ValueType: string; ValueData: "{app}\{#Exe}"; Flags: uninsdeletekey

[Run]
Filename: "{app}\{#Exe}"; Description: "{cm:LaunchProgram,{#Ad}}"; Flags: nowait postinstall skipifsilent

[Code]
function WebViewSurumu(Kok: Integer; Yol: String): Boolean;
var S: String;
begin
  Result := RegQueryStringValue(Kok, Yol + 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', S) and (S <> '') and (S <> '0.0.0.0');
end;

function InitializeSetup(): Boolean;
begin
  Result := True;
  if not (WebViewSurumu(HKLM, 'SOFTWARE\WOW6432Node\') or WebViewSurumu(HKLM, 'SOFTWARE\') or WebViewSurumu(HKCU, 'Software\')) then
  begin
    Log('WebView2 Runtime bulunamadı');
    Result := SuppressibleMsgBox(CustomMessage('WebViewYok'), mbConfirmation, MB_YESNO, IDYES) = IDYES;
  end;
end;

procedure CurUninstallStepChanged(Adim: TUninstallStep);
begin
  { Sessiz kaldırmada kullanıcı verisi korunur }
  if (Adim = usPostUninstall) and DirExists(ExpandConstant('{localappdata}\SysMLModelleyici')) then
    if SuppressibleMsgBox(CustomMessage('VeriSil'), mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
      DelTree(ExpandConstant('{localappdata}\SysMLModelleyici'), True, True, True);
end;
