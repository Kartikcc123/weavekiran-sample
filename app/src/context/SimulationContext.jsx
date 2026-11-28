import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { API_BASE_URL, WS_URL } from '../config';

const SimulationContext = createContext();

const LIMITS_STORAGE_KEY = 'weave_kiran_defect_limits';

export const DEFAULT_DEFECT_LIMITS = {
  stain: 5,
  hole: 5,
  thread: 5
};

const DEFECT_LABELS = {
  stain: 'Stain',
  hole: 'Hole',
  thread: 'Thread Error'
};

export function getGroupedDefectCounts(defectCounts = {}) {
  let stain = 0;
  let hole = 0;
  let thread = 0;
  for (const [k, v] of Object.entries(defectCounts || {})) {
    const kl = String(k).toLowerCase();
    const val = Number(v) || 0;
    if (kl.includes('stain')) {
      stain += val;
    } else if (kl.includes('hole')) {
      hole += val;
    } else if (kl.includes('thread') || kl.includes('warp') || kl.includes('weft') || kl.includes('seam')) {
      thread += val;
    }
  }
  return { stain, hole, thread };
}

function loadSavedLimits() {
  try {
    const raw = localStorage.getItem(LIMITS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        stain: Number(parsed.stain ?? DEFAULT_DEFECT_LIMITS.stain),
        hole: Number(parsed.hole ?? DEFAULT_DEFECT_LIMITS.hole),
        thread: Number(parsed.thread ?? DEFAULT_DEFECT_LIMITS.thread)
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_DEFECT_LIMITS };
}

export function SimulationProvider({ children }) {
  // Session Stats
  const [stats, setStats] = useState({
    totalDefects: 0,
    majorDefects: 0,
    normalCount: 0,
    defectCounts: {}
  });

  // Track when current inspection session started (resets on Reset Session)
  const [sessionStartTime, setSessionStartTime] = useState(() => Date.now());

  // Company Defect Acceptance Limits (max accepted defects before machine stops)
  const [defectLimits, setDefectLimits] = useState(loadSavedLimits);

  // Production / Backend Status
  const [backendStatus, setBackendStatus] = useState(null);

  // Live production & inspection state
  const [production, setProduction] = useState({
    arduino_connected: false,
    fabric_speed: null,
    fabric_inspected: null,
    loom_running: false
  });

  // Live Events & Bounding Boxes
  const [recentDetections, setRecentDetections] = useState([]);
  const [currentDefect, setCurrentDefect] = useState(null);
  const [frameDetections, setFrameDetections] = useState([]);
  const [frameSize, setFrameSize] = useState({ width: 640, height: 480 });
  const [awaitingFrameAck, setAwaitingFrameAck] = useState(false);

  // Connection states
  const [wsStatus, setWsStatus] = useState('CONNECTING'); // CONNECTING, ONLINE, OFFLINE
  const wsRef = useRef(null);
  const audioCtxRef = useRef(null);
  const ackTimerRef = useRef(null);

  const playAlertBeep = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1000, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } catch {
      // Ignore browser autoplay restrictions before first click
    }
  }, []);

  const playStopAlarm = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      [0, 0.22, 0.44].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(740, ctx.currentTime + offset);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.18);
      });
    } catch {
      // Ignore browser autoplay restrictions
    }
  }, []);

  // Sync saved defect acceptance limits with backend
  const syncLimitsToBackend = useCallback(async (limitsToSync) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/defect-limits`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(limitsToSync)
      });
      if (res.ok) {
        const data = await res.json();
        if (data.production) {
          setProduction(prev => ({ ...prev, ...data.production }));
          setBackendStatus(prev => (prev ? { ...prev, ...data.production } : data.production));
        }
      }
    } catch {
      // Backend might be offline; local evaluation still works
    }
  }, []);

  const updateDefectLimit = useCallback((defectKey, newLimitValue) => {
    const numericLimit = Number(newLimitValue);
    if (Number.isNaN(numericLimit) || numericLimit < 0) return;

    setDefectLimits(prev => {
      const next = { ...prev, [defectKey]: numericLimit };
      try {
        localStorage.setItem(LIMITS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage error
      }
      syncLimitsToBackend(next);
      return next;
    });
  }, [syncLimitsToBackend]);

  // 1. Fetch initial status & stats
  const fetchInitialData = async () => {
    try {
      await syncLimitsToBackend(loadSavedLimits());

      const resStatus = await fetch(`${API_BASE_URL}/status`);
      if (resStatus.ok) {
        const statusData = await resStatus.json();
        setBackendStatus(statusData);
        setProduction(prev => ({
          ...prev,
          arduino_connected: Boolean(statusData.arduino_connected),
          fabric_speed: statusData.fabric_speed ?? prev.fabric_speed,
          fabric_inspected: statusData.fabric_inspected ?? prev.fabric_inspected,
          loom_running: Boolean(statusData.loom_running)
        }));
      }

      const resStats = await fetch(`${API_BASE_URL}/stats`);
      if (resStats.ok) {
        const data = await resStats.json();
        setStats({
          totalDefects: data.total_defects,
          majorDefects: data.major_defects,
          defectCounts: data.defect_counts
        });
      }

      const resHistory = await fetch(`${API_BASE_URL}/api/defects?limit=50`);
      if (resHistory.ok) {
        const historyData = await resHistory.json();
        const mappedHistory = historyData.map(e => ({
          id: e.track_id,
          event_id: e.event_id,
          timestamp: e.timestamp,
          type: e.defect_type,
          confidence: e.confidence,
          severity: e.severity,
          fabricPosition: e.fabric_position != null ? `${e.fabric_position} m` : '—'
        }));
        setRecentDetections(mappedHistory);
      }
    } catch (err) {
      console.error("Backend offline or inaccessible:", err);
    }
  };

  // 2. Manage WebSocket Connection
  useEffect(() => {
    fetchInitialData();

    let reconnectTimeout = null;

    const connectWebSocket = () => {
      setWsStatus('CONNECTING');
      const ws = new WebSocket(`${WS_URL}/ws/detections`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsStatus('ONLINE');
        setAwaitingFrameAck(false);
        console.log("[WS] Connected");
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          setAwaitingFrameAck(false);
          if (ackTimerRef.current) {
            clearTimeout(ackTimerRef.current);
            ackTimerRef.current = null;
          }

          if (payload.frame_size) {
            setFrameSize(payload.frame_size);
          }
          if (Array.isArray(payload.frame_detections)) {
            setFrameDetections(payload.frame_detections);
          }

          // If session was reset by any client, clear all local state to zero
          if (payload.session_reset) {
            setRecentDetections([]);
            setCurrentDefect(null);
            setFrameDetections([]);
            setSessionStartTime(Date.now());
          }

          // Update stats from the payload
          if (payload.stats) {
            setStats({
              totalDefects: payload.stats.total_defects ?? 0,
              majorDefects: payload.stats.major_defects ?? 0,
              normalCount: payload.stats.normal_count ?? 0,
              defectCounts: payload.stats.defect_counts || {}
            });
          }

          // Update production data (Arduino + Inspection status)
          if (payload.production) {
            setProduction(payload.production);
            setBackendStatus(prev => prev ? {
              ...prev,
              ...payload.production
            } : payload.production);
          }

          // Handle NEW events (adding brand new rows to recent detections)
          if (payload.new_events && payload.new_events.length > 0) {
            const timestampStr = payload.timestamp;

            const shouldBeep = payload.new_events.some(e => (e.confidence || 0) >= 0.35);
            if (shouldBeep) {
              playAlertBeep();
            }

            const newRows = payload.new_events.map(e => ({
              id: e.track_id,
              event_id: e.event_id,
              timestamp: e.timestamp || timestampStr,
              type: e.defect_type || e.class_name,
              confidence: e.confidence,
              severity: e.severity,
              fabricPosition: e.fabric_position != null ? `${e.fabric_position} m` : '—'
            }));

            setRecentDetections(curr => {
              const updated = [...newRows, ...curr];
              return updated.slice(0, 50);
            });
          }

          // Handle CURRENT events (updates max confidence of existing rows + Current Defect panel)
          if (payload.current_detections) {
            if (payload.current_detections.length > 0) {
              setRecentDetections(curr => {
                let changed = false;
                const next = curr.map(row => {
                  const update = payload.current_detections.find(d => d.track_id === row.id);
                  if (update && update.confidence > row.confidence) {
                    changed = true;
                    return { ...row, confidence: update.confidence, severity: update.severity };
                  }
                  return row;
                });
                return changed ? next : curr;
              });

              const maxDet = payload.current_detections.reduce((prev, curr) =>
                prev.confidence > curr.confidence ? prev : curr
              );

              if (maxDet && maxDet.class_name) {
                setCurrentDefect({
                  type: maxDet.class_name,
                  confidence: maxDet.confidence,
                  severity: maxDet.severity
                });
              } else {
                setCurrentDefect(null);
              }
            } else {
              setCurrentDefect(null);
            }
          }
        } catch (err) {
          console.error("WebSocket message parse error:", err);
        }
      };

      ws.onclose = () => {
        setWsStatus('OFFLINE');
        setCurrentDefect(null);
        setFrameDetections([]);
        setAwaitingFrameAck(false);
        reconnectTimeout = setTimeout(() => {
          connectWebSocket();
        }, 3000);
      };

      ws.onerror = () => {};
    };

    connectWebSocket();

    return () => {
      clearTimeout(reconnectTimeout);
      if (ackTimerRef.current) clearTimeout(ackTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [playAlertBeep]);

  const sendCameraFrame = useCallback((dataUrl) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    if (awaitingFrameAck) return false;

    try {
      setAwaitingFrameAck(true);
      ws.send(JSON.stringify({ type: 'frame', image: dataUrl }));
      ackTimerRef.current = setTimeout(() => {
        setAwaitingFrameAck(false);
      }, 1500);
      return true;
    } catch {
      setAwaitingFrameAck(false);
      return false;
    }
  }, [awaitingFrameAck]);

  const resetSession = async () => {
    const res = await fetch(`${API_BASE_URL}/api/reset`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || 'Could not reset session');
    }
    setStats({ totalDefects: 0, majorDefects: 0, normalCount: 0, defectCounts: {} });
    setRecentDetections([]);
    setCurrentDefect(null);
    setFrameDetections([]);
    setSessionStartTime(Date.now());
    setProduction(prev => ({
      ...prev,
      ...data,
      fabric_inspected: 0,
      fabric_speed: 0,
      loom_running: Boolean(data.loom_running)
    }));
    setBackendStatus(prev => (prev ? {
      ...prev,
      ...data,
      fabric_inspected: 0,
      fabric_speed: 0
    } : data));
    return data;
  };

  const sendLoomCommand = async (command) => {
    const res = await fetch(`${API_BASE_URL}/api/loom/${command}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || 'Arduino is not connected from your device');
    }
    setProduction(prev => ({ ...prev, ...data }));
    setBackendStatus(prev => prev ? { ...prev, ...data } : data);
    return data;
  };

  const startLoom = () => sendLoomCommand('start');
  const stopLoom = () => sendLoomCommand('stop');

  // Evaluate defect counts against company acceptance limits (stops machine when count > limit)
  const groupedDefectCounts = useMemo(
    () => getGroupedDefectCounts(stats?.defectCounts),
    [stats?.defectCounts]
  );

  const exceededDefects = useMemo(() => {
    const list = [];
    for (const key of ['stain', 'hole', 'thread']) {
      const limit = Number(defectLimits?.[key] ?? DEFAULT_DEFECT_LIMITS[key]);
      const count = groupedDefectCounts[key] ?? 0;
      if (limit >= 0 && count > limit) {
        list.push({
          id: key,
          name: DEFECT_LABELS[key],
          count,
          limit
        });
      }
    }
    return list;
  }, [defectLimits, groupedDefectCounts]);

  const machineStoppedByLimit = exceededDefects.length > 0;
  const autoStoppedReason = useMemo(() => {
    if (!machineStoppedByLimit) return null;
    const details = exceededDefects
      .map(d => `${d.name} (${d.count} found / ${d.limit} accepted)`)
      .join(', ');
    return `Machine stopped: Limit exceeded for ${details}`;
  }, [machineStoppedByLimit, exceededDefects]);

  const prevStoppedByLimitRef = useRef(false);
  useEffect(() => {
    if (machineStoppedByLimit && !prevStoppedByLimitRef.current) {
      playStopAlarm();
      setProduction(prev => ({ ...prev, loom_running: false, motor_state: 'STOPPED' }));
      setBackendStatus(prev => (prev ? { ...prev, loom_running: false, motor_state: 'STOPPED' } : prev));
      if (production?.arduino_connected && production?.loom_running) {
        fetch(`${API_BASE_URL}/api/loom/stop`, { method: 'POST' }).catch(() => {});
      }
    }
    prevStoppedByLimitRef.current = machineStoppedByLimit;
  }, [machineStoppedByLimit, playStopAlarm, production?.arduino_connected, production?.loom_running]);

  return (
    <SimulationContext.Provider value={{
      stats,
      sessionStartTime,
      groupedDefectCounts,
      defectLimits,
      updateDefectLimit,
      exceededDefects,
      machineStoppedByLimit,
      autoStoppedReason,
      backendStatus,
      production,
      recentDetections,
      currentDefect,
      frameDetections,
      frameSize,
      wsStatus,
      sendCameraFrame,
      resetSession,
      startLoom,
      stopLoom
    }}>
      {children}
    </SimulationContext.Provider>
  );
}

export function useSimulation() {
  return useContext(SimulationContext);
}
