import { open } from "@tauri-apps/plugin-dialog";
import { invoke } from "./invoke";

/** The system's "open file" dialog: the path picked, or `null`. */
export const pickFile = (extensions: string[]) =>
  open({ multiple: false, directory: false, filters: [{ name: extensions.join(", "), extensions }] });

export const pickFolder = () => open({ multiple: false, directory: true });

/** The system's "save" dialog; the backend writes the file and answers with where. */
export const saveTextFile = (defaultName: string, contents: string) =>
  invoke<string | null>("save_text_file", { defaultName, contents });

/** The same for bytes, as Base64 without a `data:` prefix. */
export const saveBinaryFile = (defaultName: string, base64: string) =>
  invoke<string | null>("save_binary_file", { defaultName, base64 });
