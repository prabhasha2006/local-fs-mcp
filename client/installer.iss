[Setup]
AppId={{A6E9A4E8-12CE-4A5D-9C8A-6C0CA1B00101}
AppName=LocalPilot
AppVersion=1.0.0
AppPublisher=EveloCore
DefaultDirName={localappdata}\Programs\LocalPilot
DefaultGroupName=LocalPilot
OutputDir=.
OutputBaseFilename=LocalPilotSetup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
SetupIconFile=desktop\icon.ico
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
UninstallDisplayIcon={app}\LocalPilot.Desktop.exe

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Additional shortcuts:"
Name: "startup"; Description: "Start LocalPilot when I sign in to Windows"; GroupDescription: "Startup:"; Flags: unchecked

[Files]
Source: "windows-package\app\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "windows-package\client\*"; DestDir: "{app}\client"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "windows-package\WebView2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{group}\LocalPilot"; Filename: "{app}\LocalPilot.Desktop.exe"
Name: "{autodesktop}\LocalPilot"; Filename: "{app}\LocalPilot.Desktop.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "LocalPilot"; ValueData: """{app}\LocalPilot.Desktop.exe"""; Tasks: startup; Flags: uninsdeletevalue

[Run]
Filename: "{tmp}\WebView2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing Microsoft Edge WebView2 Runtime..."; Flags: waituntilterminated
Filename: "{app}\LocalPilot.Desktop.exe"; Description: "Launch LocalPilot"; Flags: postinstall nowait skipifsilent
