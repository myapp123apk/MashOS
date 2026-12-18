export {};

declare global {
  interface Window {
    MashCore: any;
    MashUI: any;
    MashFilesUI: any;
    MashSettings: any;
    filesystem: any;
    MashCalendarCtrl?: any;
    MashClockAppCtrl?: any;
    MashContactsCtrl?: any;
    MashDiagnosticsCtrl?: any;
    MashDocsCtrl?: any;
    MashEditCtrl?: any;
    MashGmailCtrl?: any;
    MashGooglePortalCtrl?: any;
    MashBrowserCtrl?: any;
    MashSettingsAppCtrl?: any;
    MashSlidesCtrl?: any;
    MashSheetsCtrl?: any;
    MashShellCtrl?: any;
    MashCalcCtrl?: any;
    ImageViewerCtrl?: any;
    TextViewerCtrl?: any;
    AtlasCtrl?: any;
    MashTaskMgrCtrl?: any;
    MashMediaCtrl?: any;
    MashCodeCtrl?: any;
    DesktopMgr?: any;
    soundSystem?: any;
    processManager?: any;
    shellEngine?: any;
    windowManager?: any;
    lucide?: any;
    currentUserAccount?: any;
    _activeOpenFile?: any;
    _googleAccessToken?: any;
    setMashIconSize?: (size: 'small' | 'medium' | 'large') => void;
  }
}
