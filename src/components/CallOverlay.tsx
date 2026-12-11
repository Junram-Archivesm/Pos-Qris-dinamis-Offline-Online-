import { useEffect, useRef } from 'react';
import { Icon } from './Icons';
import type { ActiveCall } from '../lib/call';

function VideoView({
  stream,
  muted,
  className,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    if (stream) void video.play().catch(() => undefined);
    return () => {
      video.srcObject = null;
    };
  }, [stream]);

  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />;
}

/**
 * Layar panggilan suara/video. Menutupi seluruh layar supaya video terlihat
 * jelas, dengan tombol terima/tolak untuk panggilan masuk dan kontrol
 * bisukan, kamera, serta akhiri saat panggilan berjalan.
 */
export function CallOverlay({
  call,
  localStream,
  remoteStream,
  muted,
  cameraOff,
  onAccept,
  onReject,
  onHangUp,
  onToggleMute,
  onToggleCamera,
}: {
  call: ActiveCall | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  muted: boolean;
  cameraOff: boolean;
  onAccept: () => void;
  onReject: () => void;
  onHangUp: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
}) {
  if (!call) return null;

  const incoming = call.status === 'incoming';
  const statusText = incoming
    ? `Panggilan ${call.type === 'video' ? 'video' : 'suara'} masuk`
    : call.status === 'outgoing'
      ? 'Memanggil…'
      : call.status === 'connecting'
        ? 'Menghubungkan…'
        : 'Terhubung';

  return (
    <div className="call-overlay" role="dialog" aria-modal="true" aria-label="Panggilan">
      <div className={`call-stage call-${call.type}`}>
        {call.type === 'video' && remoteStream ? (
          <VideoView stream={remoteStream} className="call-remote" />
        ) : (
          <div className="call-avatar">
            <span>{(call.peer || '?').slice(0, 1).toUpperCase()}</span>
            <strong>{call.peer || 'Perangkat lain'}</strong>
          </div>
        )}

        {call.type === 'video' && localStream && (
          <VideoView stream={localStream} muted className="call-local" />
        )}

        <div className="call-top">
          <span className="call-kind">{call.type === 'video' ? 'Video' : 'Suara'}</span>
          <span className="call-status">{statusText}</span>
        </div>

        <div className="call-actions">
          {incoming ? (
            <>
              <button type="button" className="call-btn accept" onClick={onAccept}>
                <Icon name="check" size={18} /> Terima
              </button>
              <button type="button" className="call-btn reject" onClick={onReject}>
                <Icon name="close" size={18} /> Tolak
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`call-btn ${muted ? 'active' : ''}`}
                onClick={onToggleMute}
              >
                <Icon name="mic" size={18} /> {muted ? 'Bunyikan' : 'Bisukan'}
              </button>
              {call.type === 'video' && (
                <button
                  type="button"
                  className={`call-btn ${cameraOff ? 'active' : ''}`}
                  onClick={onToggleCamera}
                >
                  <Icon name="camera" size={18} /> {cameraOff ? 'Kamera mati' : 'Kamera'}
                </button>
              )}
              <button type="button" className="call-btn reject" onClick={onHangUp}>
                <Icon name="close" size={18} /> Akhiri
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
