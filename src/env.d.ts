declare const __WASM_SIZE__: number;
declare const __VERSION__: string;
interface FontData { family: string; fullName: string }
interface Window { queryLocalFonts?: () => Promise<FontData[]> }
interface LaunchParams { files: FileSystemFileHandle[] }
interface Window {
  launchQueue?: { setConsumer(run: (params: LaunchParams) => void): void };
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
  chrome?: { webview?: { postMessageWithAdditionalObjects?(message: string, objects: File[]): void } };
  EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> };
}
interface FileSystemFileHandle { requestPermission?(options: { mode: string }): Promise<string> }
