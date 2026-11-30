import { BRAND_CONFIG } from '../config/brand';
import type { SkinMode } from '../types';
import { AuthorModal } from './AuthorModal';

export interface FollowPopoverProps {
  open: boolean;
  skin: SkinMode;
  onClose: () => void;
}

export function FollowPopover({ open, onClose }: FollowPopoverProps) {
  return (
    <AuthorModal
      isOpen={open}
      onClose={onClose}
      subtitle={`${BRAND_CONFIG.zhName} · ${BRAND_CONFIG.taglineZh}`}
    />
  );
}
