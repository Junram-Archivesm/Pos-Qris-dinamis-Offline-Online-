/**
 * Panggilan suara & video antar perangkat di sesi pairing yang sama.
 *
 * Suara/video mengalir langsung antar perangkat lewat WebRTC (peer-to-peer),
 * sedangkan sinyal panggilan (offer/answer/ICE) dikirim lewat server sesi yang
 * sama dengan chat. STUN publik dipakai agar panggilan tetap tersambung saat
 * kedua perangkat berada di jaringan internet berbeda.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { postSignal, type LanCallType, type LanSignal, type LanSignalKind } from './lan';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

/** ID unik per tab: dua perangkat boleh memakai nama kasir yang sama. */
const CALL_DEVICE_ID = `call-${Math.random().toString(36).slice(2, 10)}`;

export type CallStatus = 'outgoing' | 'incoming' | 'connecting' | 'active';

export type ActiveCall = {
  status: CallStatus;
  type: LanCallType;
  peer: string;
  startedAt: number;
};

export function useCall({ token, deviceName }: { token: string | null; deviceName: string }) {
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [error, setError] = useState('');

  const callRef = useRef<ActiveCall | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const pendingOffer = useRef<{ sdp: string; type: LanCallType; peer: string } | null>(null);
  const pendingIce = useRef<RTCIceCandidateInit[]>([]);

  const updateCall = useCallback((next: ActiveCall | null) => {
    callRef.current = next;
    setCall(next);
  }, []);

  const send = useCallback(
    async (
      kind: LanSignalKind,
      callType: LanCallType,
      extra: { sdp?: string; candidate?: RTCIceCandidateInit } = {},
    ) => {
      if (!token) return;
      try {
        await postSignal(token, deviceName, {
          kind,
          callType,
          deviceId: CALL_DEVICE_ID,
          ...extra,
        });
      } catch {
        /* sinyal gagal terkirim: panggilan akan berakhir sendiri */
      }
    },
    [token, deviceName],
  );

  const stopMedia = useCallback(() => {
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMuted(false);
    setCameraOff(false);
  }, []);

  const closePeer = useCallback(() => {
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
    }
    pendingIce.current = [];
    pendingOffer.current = null;
    stopMedia();
  }, [stopMedia]);

  const endCall = useCallback(
    (message = '') => {
      closePeer();
      updateCall(null);
      setError(message);
    },
    [closePeer, updateCall],
  );

  const flushIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc) return;
    const queued = pendingIce.current;
    pendingIce.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        /* kandidat lama boleh gagal */
      }
    }
  }, []);

  const createPeer = useCallback(() => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void send('ice', callRef.current?.type ?? 'audio', { candidate: event.candidate.toJSON() });
      }
    };
    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0] ?? new MediaStream([event.track]));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        const current = callRef.current;
        if (current) {
          updateCall({ ...current, status: 'active', startedAt: current.startedAt || Date.now() });
        }
      } else if (pc.connectionState === 'failed') {
        endCall('Koneksi panggilan gagal. Periksa jaringan lalu coba lagi.');
      }
    };
    pcRef.current = pc;
    return pc;
  }, [send, updateCall, endCall]);

  const getMedia = useCallback(async (type: LanCallType) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Browser ini tidak mendukung panggilan.');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video:
        type === 'video'
          ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
          : false,
    });
    localRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, []);

  const start = useCallback(
    async (type: LanCallType) => {
      if (!token || callRef.current) return;
      setError('');
      try {
        const stream = await getMedia(type);
        const pc = createPeer();
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        updateCall({ status: 'outgoing', type, peer: '', startedAt: 0 });
        await send('offer', type, { sdp: offer.sdp });
      } catch (err) {
        const denied = err instanceof DOMException && err.name === 'NotAllowedError';
        const missing =
          err instanceof DOMException &&
          (err.name === 'NotFoundError' || err.name === 'OverconstrainedError');
        endCall(
          denied
            ? 'Izin mikrofon/kamera ditolak. Izinkan akses lalu coba lagi.'
            : missing
              ? 'Mikrofon atau kamera tidak ditemukan di perangkat ini.'
              : 'Panggilan tidak dapat dimulai.',
        );
      }
    },
    [token, getMedia, createPeer, updateCall, send, endCall],
  );

  const accept = useCallback(async () => {
    const offer = pendingOffer.current;
    if (!offer) return;
    setError('');
    try {
      const stream = await getMedia(offer.type);
      const pc = createPeer();
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      await flushIce();
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      updateCall({ status: 'connecting', type: offer.type, peer: offer.peer, startedAt: 0 });
      await send('answer', offer.type, { sdp: answer.sdp });
    } catch (err) {
      const missing =
        err instanceof DOMException &&
        (err.name === 'NotFoundError' || err.name === 'OverconstrainedError');
      endCall(
        missing ? 'Mikrofon atau kamera tidak ditemukan di perangkat ini.' : 'Panggilan tidak dapat dijawab.',
      );
    }
  }, [getMedia, createPeer, flushIce, updateCall, send, endCall]);

  const reject = useCallback(() => {
    const offer = pendingOffer.current;
    if (offer) void send('reject', offer.type);
    endCall('');
  }, [send, endCall]);

  const hangUp = useCallback(() => {
    const current = callRef.current;
    if (current) void send('hangup', current.type);
    endCall('');
  }, [send, endCall]);

  const handleSignal = useCallback(
    (signal: LanSignal) => {
      if (!token) return;
      // Abaikan sinyal milik tab ini sendiri (nama kasir boleh sama antar perangkat).
      if (signal.deviceId ? signal.deviceId === CALL_DEVICE_ID : signal.from === deviceName) return;

      if (signal.kind === 'offer') {
        if (callRef.current) {
          void send('reject', signal.callType);
          return;
        }
        if (!signal.sdp) return;
        pendingOffer.current = { sdp: signal.sdp, type: signal.callType, peer: signal.from };
        updateCall({ status: 'incoming', type: signal.callType, peer: signal.from, startedAt: 0 });
        return;
      }

      if (signal.kind === 'answer') {
        const pc = pcRef.current;
        if (!pc || !signal.sdp) return;
        void (async () => {
          try {
            await pc.setRemoteDescription({ type: 'answer', sdp: signal.sdp });
            await flushIce();
            const current = callRef.current;
            if (current) updateCall({ ...current, status: 'connecting', peer: signal.from });
          } catch {
            endCall('Jawaban panggilan tidak valid.');
          }
        })();
        return;
      }

      if (signal.kind === 'ice') {
        const pc = pcRef.current;
        if (!pc || !signal.candidate) return;
        if (pc.remoteDescription) {
          void pc.addIceCandidate(signal.candidate).catch(() => undefined);
        } else {
          pendingIce.current.push(signal.candidate);
        }
        return;
      }

      if (signal.kind === 'hangup' || signal.kind === 'reject') {
        const current = callRef.current;
        if (!current) return;
        if (signal.kind === 'reject' && current.status === 'outgoing') {
          endCall(`${signal.from} menolak panggilan.`);
          return;
        }
        endCall(signal.kind === 'hangup' ? `${signal.from} mengakhiri panggilan.` : '');
      }
    },
    [token, deviceName, send, updateCall, flushIce, endCall],
  );

  const toggleMute = useCallback(() => {
    const stream = localRef.current;
    if (!stream) return;
    const nextMuted = stream.getAudioTracks().some((track) => track.enabled);
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
  }, []);

  const toggleCamera = useCallback(() => {
    const stream = localRef.current;
    if (!stream) return;
    const nextOff = stream.getVideoTracks().some((track) => track.enabled);
    stream.getVideoTracks().forEach((track) => {
      track.enabled = !nextOff;
    });
    setCameraOff(nextOff);
  }, []);

  useEffect(() => {
    if (!token) {
      closePeer();
      updateCall(null);
    }
  }, [token, closePeer, updateCall]);

  useEffect(() => () => closePeer(), [closePeer]);

  return {
    call,
    localStream,
    remoteStream,
    muted,
    cameraOff,
    error,
    start,
    accept,
    reject,
    hangUp,
    toggleMute,
    toggleCamera,
    handleSignal,
  };
}
