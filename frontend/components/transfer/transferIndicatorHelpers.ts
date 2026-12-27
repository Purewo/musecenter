import type { DownloadItem, Song } from '../../types';
import type { TransferActivity } from '../../utils/transferActivity';
import { accountSession } from '../../utils/accountSession';
import type { ToastType } from '../common/Toast';

export type TransferIconMotion =
  | 'idle'
  | 'download'
  | 'upload'
  | 'both'
  | 'waiting_download'
  | 'waiting_upload'
  | 'waiting_both';

export interface TransferIconVisualSpec {
  motion: TransferIconMotion;
  iconColorClass: string;
  iconMotionClass: string;
  showHalo: boolean;
  haloToneClass: string;
  haloMotionClass: string;
  isWaitingOnly: boolean;
}

export function formatTransferCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function getTransferIconMotionState(activity: TransferActivity): TransferIconMotion {
  if (activity.activeCount <= 0) return 'idle';
  const cloudTransferring = activity.cloud?.transferring ?? 0;
  const upTransferring = activity.upload.transferring + cloudTransferring;
  if (activity.download.transferring > 0 && upTransferring > 0) return 'both';
  if (activity.download.transferring > 0) return 'download';
  if (upTransferring > 0) return 'upload';
  if (activity.download.active > 0 && (activity.upload.active + (activity.cloud?.active ?? 0)) > 0) return 'waiting_both';
  if (activity.download.active > 0) return 'waiting_download';
  return 'waiting_upload';
}

export function getTransferIconVisualSpec(
  activity: TransferActivity,
  isRouteActive: boolean,
): TransferIconVisualSpec {
  const motion = getTransferIconMotionState(activity);
  const isWaitingOnly = activity.activeCount > 0 && activity.transferringCount === 0;
  const cloudActive = activity.cloud?.active ?? 0;
  const uploadOnly = activity.upload.active > 0 && activity.download.active === 0 && cloudActive === 0;

  if (motion === 'idle') {
    return {
      motion,
      iconColorClass: isRouteActive ? 'text-blue-600' : 'text-slate-400 group-hover:text-blue-500',
      iconMotionClass: '',
      showHalo: false,
      haloToneClass: '',
      haloMotionClass: '',
      isWaitingOnly: false,
    };
  }

  const iconColorClass = uploadOnly ? 'text-emerald-600' : 'text-blue-600';
  const iconMotionClass =
    motion === 'download'
      ? 'transfer-icon-bob-down'
      : motion === 'upload'
        ? 'transfer-icon-bob-up'
        : motion === 'both'
          ? 'transfer-icon-bob-both'
          : '';

  const haloToneClass = uploadOnly
    ? (isWaitingOnly ? 'bg-emerald-500/10' : 'bg-emerald-500/15')
    : (isWaitingOnly ? 'bg-blue-500/10' : 'bg-blue-500/15');

  return {
    motion,
    iconColorClass,
    iconMotionClass,
    showHalo: true,
    haloToneClass,
    haloMotionClass: activity.transferringCount > 0 ? 'transfer-halo-pulse' : '',
    isWaitingOnly,
  };
}

export function buildTransferAriaLabel(activity: TransferActivity): {
  ariaLabel: string;
  title: string | undefined;
} {
  if (activity.activeCount <= 0) {
    return { ariaLabel: '传输', title: undefined };
  }

  const segments: string[] = [];

  if (activity.download.active > 0) {
    const waitingParts: string[] = [];
    if (activity.download.selectingSave > 0) {
      waitingParts.push(`等待选择保存位置 ${activity.download.selectingSave}`);
    }
    if (activity.download.saving > 0) {
      waitingParts.push(`正在保存 ${activity.download.saving}`);
    }
    if (waitingParts.length > 0) {
      segments.push(`下载任务 ${activity.download.active} 项（${waitingParts.join('、')}）`);
    } else {
      segments.push(`正在下载 ${activity.download.active} 项`);
    }
  }

  if (activity.upload.active > 0) {
    if (activity.upload.awaitingConfirmation > 0) {
      segments.push(`上传任务 ${activity.upload.active} 项（等待远端确认 ${activity.upload.awaitingConfirmation}）`);
    } else {
      segments.push(`正在上传 ${activity.upload.active} 项`);
    }
  }

  if ((activity.cloud?.active ?? 0) > 0) {
    segments.push(`云端转存 ${activity.cloud.active} 项`);
  }

  const summary = `传输，${segments.join('；')}`;
  return { ariaLabel: summary, title: summary };
}

export interface DesktopDownloadController {
  downloadQueue?: readonly DownloadItem[];
  handleStartDownload: (song: Song) => void;
}

export type DownloadFeedbackOutcome =
  | 'unauthenticated'
  | 'already_downloading'
  | 'resumed'
  | 'started'
  | 'ignored';

export function startDesktopDownloadWithFeedback(
  song: Song,
  downloads: DesktopDownloadController,
  showToast: (message: string, type?: ToastType) => void,
  getSessionStatus: () => string = () => accountSession.getSnapshot().status,
): DownloadFeedbackOutcome {
  if (getSessionStatus() !== 'ready') {
    return 'unauthenticated';
  }

  const existing = downloads.downloadQueue?.find((item) => item.id === song.id);
  if (existing) {
    if (existing.status === 'downloading') {
      showToast('该歌曲已在下载中', 'info');
      return 'already_downloading';
    }
    if (existing.status === 'paused') {
      downloads.handleStartDownload(song);
      showToast('已继续下载', 'download_start');
      return 'resumed';
    }
    if (existing.status === 'completed') {
      return 'ignored';
    }
  }

  downloads.handleStartDownload(song);
  showToast('已加入下载队列', 'download_start');
  return 'started';
}
