// Words that differ between the Mac and Windows builds of the console.
// Read once: the platform never changes while the app is open.
const WIN = typeof window !== 'undefined' && window.desktop?.platform === 'win32';

export const MOD = WIN ? 'Ctrl+' : '⌘';                     // shortcut modifier label
export const HERE = WIN ? 'this PC' : 'this Mac';
export const HERES = WIN ? "this PC's" : "this Mac's";
export const HERE_CAP = WIN ? 'This PC' : 'This Mac';
export const FILE_MGR = WIN ? 'File Explorer' : 'Finder';
export const KEYSTORE = WIN ? "Windows' encrypted storage for your account" : "this Mac's Keychain";
export const REOPEN = WIN ? 'Close JCommerce Console fully (also from the tray, if it is there) and open it again' : 'Quit JCommerce Console with ⌘Q and open it again';
export const CLOCK_FIX = WIN ? 'Fix the clock in Settings → Time & Language → Date & time.' : "Fix the Mac's clock in System Settings → General → Date & Time.";
