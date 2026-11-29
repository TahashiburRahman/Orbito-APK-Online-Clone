import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { isNativeApkShell } from '../utils/runtimeEnv.ts';
import { usePWAInstall } from './usePWAInstall.ts';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({
  compact = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isNativeApkShell()) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="wood-panel pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full border border-[#C84E32]/60 px-3.5 text-xs font-semibold text-[#FAF3EA] shadow-md transition active:scale-95 hover:border-[#DDA35D]"
      >
        <Download className="h-3.5 w-3.5 text-[#DDA35D]" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="wood-panel pointer-events-auto inline-flex h-11 items-center gap-1.5 rounded-full border border-[#C84E32]/60 px-3.5 text-xs font-semibold text-[#FAF3EA] shadow-md transition active:scale-95"
        >
          <Share className="h-3.5 w-3.5 text-[#DDA35D]" />
          <span>{compact ? 'Install' : 'Add to Home'}</span>
        </button>

        {showIOSGuide && (
          <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-orbito-fade">
            <div className="wood-panel w-full max-w-sm rounded-3xl border border-[#E8C8A0]/15 p-6 shadow-2xl animate-orbito-slide-up">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#FAF3EA]">
                  Install Orbito 3D
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FAF3EA]/10 text-[#FAF3EA]"
                  aria-label="Close install instructions"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-[#D8C5B6]">
                <li>
                  1. Tap the <strong className="text-[#FAF3EA]">Share</strong> button in
                  Safari&apos;s toolbar.
                </li>
                <li>
                  2. Scroll down and tap{' '}
                  <strong className="text-[#FAF3EA]">Add to Home Screen</strong>.
                </li>
                <li>3. Launch Orbito offline anytime from your home screen.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full rounded-2xl bg-gradient-to-r from-[#B8442C] to-[#D45D3E] py-3 text-sm font-semibold text-[#FAF3EA] transition active:scale-95"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
