; IVTV 2.0 Final Windows Installer Script (Inno Setup 6)

#define MyAppName "Leo TV"
#ifndef MyAppVersion
  #define MyAppVersion "2.0.142"
#endif
#define MyAppPublisher "Leo TV"
#define MyAppExeName "IVTV.exe"

[Setup]
AppId={{8F6A9E3C-4B21-4E5B-9C7A-2D8F1E4B6A20}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} v{#MyAppVersion}
AppPublisher={#MyAppPublisher}
VersionInfoVersion={#MyAppVersion}.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription=Leo TV Italian Edition Live TV and Media Player Setup
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}.0
VersionInfoCopyright=Copyright (c) 2026 IVTV
DefaultDirName={localappdata}\{#MyAppName}
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir=..\dist
OutputBaseFilename=LeoTV-v{#MyAppVersion}-Setup
SetupIconFile=..\assets\ivtv.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2
SolidCompression=no
WizardStyle=modern
DisableProgramGroupPage=yes
CloseApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "staging\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--theater"; WorkingDir: "{app}"; IconFilename: "{app}\assets\ivtv.ico"; Comment: "Launch IVTV 2.0 Cinematic Live TV Player"
Name: "{group}\Stop {#MyAppName} Server"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--stop"; WorkingDir: "{app}"; IconFilename: "{app}\assets\ivtv.ico"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--theater"; WorkingDir: "{app}"; IconFilename: "{app}\assets\ivtv.ico"; Comment: "Launch IVTV 2.0 Cinematic Live TV Player"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--theater"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\{#MyAppExeName}"; Parameters: "--stop"; WorkingDir: "{app}"; Flags: waituntilterminated; RunOnceId: "StopIVTVServer"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\.standalone_app_profile"
Type: filesandordirs; Name: "{app}\__pycache__"
Type: files; Name: "{app}\server.log"
