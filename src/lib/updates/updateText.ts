import type { MenuCheckResult, UpdateState } from './updateController';

export type BannerAction = 'later' | 'update' | 'retry';

export interface BannerView {
  message: string;
  actions: BannerAction[];
  busy: boolean;
}

export const ACTION_LABELS: Record<BannerAction, string> = {
  later: 'Later',
  update: 'Update and restart',
  retry: 'Try again',
};

export function bannerView(state: UpdateState): BannerView | null {
  switch (state.kind) {
    case 'none':
    case 'hidden':
      return null;
    case 'available':
      return {
        message: `Astute Money ${state.version} is available.`,
        actions: ['later', 'update'],
        busy: false,
      };
    case 'downloading':
      return {
        message: `Downloading Astute Money ${state.version}…`,
        actions: ['later', 'update'],
        busy: true,
      };
    case 'failed':
      return { message: "Couldn't download the update.", actions: ['retry'], busy: false };
    case 'restarting':
      return {
        message: `Installing Astute Money ${state.version}…`,
        actions: [],
        busy: true,
      };
  }
}

export function menuCheckMessage(result: MenuCheckResult, currentVersion: string): string | null {
  switch (result) {
    case 'found':
      return null;
    case 'upToDate':
      return `You're up to date. Astute Money ${currentVersion}.`;
    case 'failed':
      return "Couldn't check for updates. Check your internet connection and try again.";
    case 'disabled':
      return 'Updates are off in development builds.';
  }
}
