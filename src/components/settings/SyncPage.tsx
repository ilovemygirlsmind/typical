import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { Cloud, FolderOpen, RefreshCw } from "lucide-react";
import { PillToggle } from "../../design/primitives/PillToggle";
import { since } from "../../lib/since";
import { useT } from "../../lib/i18n";
import { useCloudStore } from "../../state/cloudStore";
import { Group, Row } from "./kit";

export function SyncPage() {
  const t = useT();
  const info = useCloudStore((s) => s.info);
  const status = useCloudStore((s) => s.status);
  const repoProgress = useCloudStore((s) => s.repoProgress);
  const error = useCloudStore((s) => s.error);
  const lastSyncedAt = useCloudStore((s) => s.lastSyncedAt);
  const devices = useCloudStore((s) => s.devices);
  const configureSync = useCloudStore((s) => s.configureSync);
  const syncNow = useCloudStore((s) => s.syncNow);

  if (!info) return null;
  const dir = info.dir ?? info.suggestedDir;

  const choose = async () => {
    const picked = await open({
      directory: true,
      multiple: false,
      title: t("sync.chooseTitle"),
      defaultPath: info.dir ?? info.dropboxDir ?? undefined,
    });
    if (typeof picked === "string") await configureSync(picked, true);
  };

  const statusText =
    status === "syncing"
      ? repoProgress
        ? t("sync.statusRepos", { done: repoProgress.done, total: repoProgress.total })
        : t("sync.statusSyncing")
      : status === "error"
        ? t("sync.statusError", { error: error ?? "" })
        : status === "idle" && lastSyncedAt
          ? t("sync.statusSynced", { when: since(lastSyncedAt) })
          : t("sync.statusOff");

  return (
    <>
      <Group title={t("sync.title")}>
        <Row label={t("sync.enable")} sub={t("sync.enableSub")} keywords="cloud dropbox sync devices">
          <PillToggle
            on={info.enabled}
            onChange={(on) => {
              if (on && !dir) void choose();
              else void configureSync(dir ?? null, on);
            }}
            label={t("sync.enable")}
          />
        </Row>
        <Row
          label={t("sync.folder")}
          sub={
            dir ? (
              <button
                className="path-link detail-mono set-folder-path"
                title={dir}
                onClick={() => void revealItemInDir(dir).catch(() => {})}
              >
                {dir}
              </button>
            ) : (
              t("sync.noDropbox")
            )
          }
          keywords="dropbox folder path"
        >
          <button className="set-btn" onClick={() => void choose()}>
            <FolderOpen size={13} strokeWidth={1.5} />
            {t("sync.choose")}
          </button>
        </Row>
        {info.enabled && (
          <Row label={t("sync.status")} sub={statusText} keywords="sync now status">
            <button className="set-btn" onClick={() => void syncNow()} disabled={status === "syncing"}>
              <RefreshCw size={13} strokeWidth={1.5} className={status === "syncing" ? "spin" : ""} />
              {t("sync.now")}
            </button>
          </Row>
        )}
      </Group>

      {info.enabled && (
        <Group title={t("sync.devices")}>
          <Row
            label={
              <span className="sync-device">
                <Cloud size={13} strokeWidth={1.5} /> {info.deviceName}
              </span>
            }
            sub={t("sync.thisDevice")}
          />
          {devices.map((d) => (
            <Row
              key={d.id}
              label={
                <span className="sync-device">
                  <Cloud size={13} strokeWidth={1.5} /> {d.name}
                </span>
              }
              sub={
                d.updatedAt ? t("sync.deviceSeen", { when: since(Date.parse(d.updatedAt)) }) : undefined
              }
            />
          ))}
          {devices.length === 0 && <Row label={t("sync.noDevices")} sub={t("sync.noDevicesSub")} />}
        </Group>
      )}

      <Group title={t("sync.whatTitle")}>
        <Row label={t("sync.whatCuration")} sub={t("sync.whatCurationSub")} />
        <Row label={t("sync.whatFonts")} sub={t("sync.whatFontsSub")} />
        <Row label={t("sync.whatRepos")} sub={t("sync.whatReposSub")} />
        <Row label={t("sync.whatNot")} sub={t("sync.whatNotSub")} />
      </Group>
    </>
  );
}
