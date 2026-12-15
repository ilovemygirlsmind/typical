// In-app updates. The app asks GitHub for the newest release's latest.json, and installs it
// only if it is signed with the key whose public half is in tauri.conf.json.
import { ask } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { toast } from "../design/primitives/Toast";
import { t as translate } from "./i18n";
import { ipc } from "./ipc";

let busy = false;

/** `manual` is true when the user pressed the button: then "nothing new" and errors are shown too. */
export async function checkForUpdate(manual: boolean): Promise<void> {
  if (busy) return;
  if (import.meta.env.DEV) {
    // The dev build (pnpm tauri dev) must never offer an update: installing one replaces the
    // installed app and relaunches that instead. Dev-only wording, so it is not translated.
    if (manual) toast.info("The live version doesn't update itself");
    return;
  }
  busy = true;
  try {
    if (await ipc.portableDir().catch(() => null)) {
      // A portable copy has no installer to run; it is replaced by hand.
      if (manual) toast.info(translate("update.portable"));
      return;
    }
    const update = await check();
    if (!update) {
      if (manual) toast.success(translate("update.none"));
      return;
    }
    const yes = await ask(translate("update.available", { version: update.version }), {
      title: "Typical",
      kind: "info",
      okLabel: translate("update.install"),
      cancelLabel: translate("update.later"),
    });
    if (!yes) return;
    toast.info(translate("update.downloading"));
    await update.downloadAndInstall();
    await relaunch();
  } catch (e) {
    if (manual) toast.error(translate("update.failed"), String(e));
  } finally {
    busy = false;
  }
}
