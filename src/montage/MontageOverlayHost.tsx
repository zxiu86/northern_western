import React, { useEffect, useRef, useState } from 'react';
import { bundleMontageToSelfContainedHtml } from './MontageBundle';
import { buildInstrumentedMontageHtml } from './MontageClockBridge';
import { MontageDescriptor, MontageFrameSync } from './MontageTypes';

interface IframeMontageWindow extends Window {
  __montageSync?: (timeSeconds: number, durationSeconds: number, playing: boolean) => void;
}

export interface MontageOverlayHostProps {
  activeMontage: MontageDescriptor | null;
  registerSyncHandler: (handler: (frame: MontageFrameSync) => void) => () => void;
}

/**
 * Live 60fps HTML/CSS/JS Montage Overlay Host.
 * Sits directly inside `[data-testid="world-canvas-container"]` so 9:16, 16:9,
 * and full viewports match frame dimensions identically, and receives imperative
 * timeline ticks directly from WorldScene without causing React re-renders.
 */
export const MontageOverlayHost: React.FC<MontageOverlayHostProps> = ({
  activeMontage,
  registerSyncHandler,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [instrumentedHtml, setInstrumentedHtml] = useState<string | null>(null);
  const loadedSignatureRef = useRef<string>('');
  const iframeReadyRef = useRef<boolean>(false);
  const reloadPendingRef = useRef<boolean>(false);
  const lastSyncedTimeRef = useRef<number>(-1);
  const latestFrameRef = useRef<MontageFrameSync>({
    active: false,
    playing: false,
    timeSeconds: 0,
    durationSeconds: 0,
    width: 0,
    height: 0,
  });

  // Auto-load & re-bundle whenever discovered montage or its file signature changes on disk
  useEffect(() => {
    let cancelled = false;
    if (!activeMontage) {
      loadedSignatureRef.current = '';
      iframeReadyRef.current = false;
      setInstrumentedHtml(null);
      return;
    }

    const targetSig = `${activeMontage.id}::${activeMontage.signature}`;
    loadedSignatureRef.current = targetSig;
    iframeReadyRef.current = false;
    lastSyncedTimeRef.current = -1;

    void bundleMontageToSelfContainedHtml(activeMontage)
      .then((selfHtml) => {
        if (cancelled) return;
        setInstrumentedHtml(buildInstrumentedMontageHtml(selfHtml));
      })
      .catch(() => {
        if (cancelled) return;
        setInstrumentedHtml(null);
      });

    return () => {
      cancelled = true;
    };
  }, [activeMontage]);

  const pushFrameToIframe = (frame: MontageFrameSync): void => {
    const container = containerRef.current;
    if (container) {
      const nextActive = frame.active && Boolean(activeMontage);
      container.style.opacity = nextActive ? '1' : '0';
      container.setAttribute('data-montage-active', nextActive ? 'true' : 'false');
      container.setAttribute('data-montage-time', frame.timeSeconds.toFixed(3));
      container.setAttribute('data-montage-playing', frame.playing ? 'true' : 'false');
    }

    if (!frame.active || !activeMontage || !instrumentedHtml) {
      return;
    }

    const iframe = iframeRef.current;
    if (!iframe) return;

    // On backward scrub or restart, reload cached srcdoc cleanly so stateful JS starts accurately from 0 -> t
    if (
      iframeReadyRef.current &&
      !reloadPendingRef.current &&
      lastSyncedTimeRef.current >= 0 &&
      frame.timeSeconds < lastSyncedTimeRef.current - 0.06
    ) {
      iframeReadyRef.current = false;
      reloadPendingRef.current = true;
      lastSyncedTimeRef.current = -1;
      iframe.srcdoc = instrumentedHtml;
      return;
    }

    if (!iframeReadyRef.current) {
      return;
    }

    const win = iframe.contentWindow as IframeMontageWindow | null;
    if (win && typeof win.__montageSync === 'function') {
      win.__montageSync(frame.timeSeconds, frame.durationSeconds, frame.playing);
      lastSyncedTimeRef.current = frame.timeSeconds;
    }
  };

  // Subscribe imperatively to WorldScene frame ticks (zero React re-renders per frame)
  useEffect(() => {
    const unregister = registerSyncHandler((frame) => {
      latestFrameRef.current = frame;
      pushFrameToIframe(frame);
    });
    return unregister;
  });

  if (!activeMontage || !instrumentedHtml) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      data-testid="montage-overlay-host"
      data-montage-id={activeMontage.id}
      data-montage-active="false"
      data-montage-time="0.000"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[5] overflow-hidden transition-opacity duration-150"
      style={{ opacity: 0 }}
    >
      <iframe
        ref={iframeRef}
        key={`${activeMontage.id}::${activeMontage.signature}`}
        data-testid="montage-overlay-iframe"
        title={activeMontage.name}
        sandbox="allow-scripts allow-same-origin"
        srcDoc={instrumentedHtml}
        onLoad={() => {
          iframeReadyRef.current = true;
          reloadPendingRef.current = false;
          lastSyncedTimeRef.current = -1;
          pushFrameToIframe(latestFrameRef.current);
        }}
        className="w-full h-full border-0 block pointer-events-none"
        style={{ background: 'transparent' }}
      />
    </div>
  );
};
