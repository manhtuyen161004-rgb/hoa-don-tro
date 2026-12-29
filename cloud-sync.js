/**
 * Cloud Auto-Sync module for Hóa đơn trọ (Supabase Auth + PostgREST)
 * Zero external CDN dependencies so the PWA stays 100% offline-capable.
 * Only uses the public project URL and publishable key (sb_publishable_...).
 * All access is enforced server-side by Postgres RLS (user_id = auth.uid()).
 */
(function () {
  "use strict";

  const SUPABASE_URL = "https://ginbjbvlncvsmcqlirup.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_erISWaLDBasV3ZwSNijOSA_W3ln7ehe";
  const TABLE_URL = `${SUPABASE_URL}/rest/v1/user_app_state`;

  const SESSION_KEY = "hoadontro_supabase_session_v1";
  const META_KEY = "hoadontro_cloud_meta_v1";

  let session = loadJSON(SESSION_KEY, null);
  let meta = loadJSON(META_KEY, {
    pendingSync: false,
    localDirtyAt: null,
    lastSyncedAt: null,
    cloudUpdatedAt: null,
    lastUserId: null,
    lastSyncError: null,
    hasLocalEdits: false
  });

  let callbacks = {
    getState: () => null,
    hasLocalData: () => false,
    onRemoteState: () => {},
    onStatusChange: () => {},
    showToast: () => {}
  };

  let syncStatus = "signed_out"; // signed_out | syncing | synced | pending | error
  let syncInFlight = null;
  let pushTimer = null;
  let lastPullAttemptAt = 0;

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function saveJSON(key, val) {
    try {
      if (val === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(val));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function saveSession(next) {
    session = next;
    saveJSON(SESSION_KEY, session);
  }

  function saveMeta() {
    saveJSON(META_KEY, meta);
  }

  function setStatus(status, errorMsg) {
    syncStatus = status;
    if (errorMsg !== undefined) {
      meta.lastSyncError = errorMsg;
      saveMeta();
    }
    callbacks.onStatusChange(getPublicInfo());
  }

  function getPublicInfo() {
    return {
      status: syncStatus,
      signedIn: Boolean(session && session.access_token && session.user),
      email: session && session.user ? session.user.email : "",
      pendingSync: Boolean(meta.pendingSync),
      lastSyncedAt: meta.lastSyncedAt,
      cloudUpdatedAt: meta.cloudUpdatedAt,
      lastSyncError: meta.lastSyncError
    };
  }

  function fmtVnTime(iso) {
    if (!iso) return "Chưa đồng bộ";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const p = (n) => String(n).padStart(2, "0");
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function translateError(rawMsg) {
    const m = String(rawMsg || "").toLowerCase();
    if (m.includes("invalid login credentials")) return "Sai email hoặc mật khẩu.";
    if (m.includes("email not confirmed")) return "Email chưa được xác nhận. Hãy mở hộp thư bấm liên kết xác nhận trước khi đăng nhập.";
    if (m.includes("user already registered") || m.includes("already been registered")) return "Email này đã đăng ký rồi. Hãy bấm ĐĂNG NHẬP.";
    if (m.includes("password should be at least")) return "Mật khẩu phải từ 6 ký tự trở lên.";
    if (m.includes("unable to validate email") || m.includes("invalid email")) return "Địa chỉ email không hợp lệ.";
    if (m.includes("rate limit") || m.includes("too many requests")) return "Thao tác hơi nhanh, vui lòng thử lại sau ít phút.";
    if (m.includes("networkerror") || m.includes("failed to fetch")) return "Không có kết nối mạng. Dữ liệu vẫn lưu trên máy và sẽ tự đồng bộ khi có mạng.";
    if (m.includes("invalid refresh token") || m.includes("jwt expired") || m.includes("session")) return "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.";
    return rawMsg || "Lỗi kết nối đám mây.";
  }

  function normalizeSession(payload) {
    if (!payload || !payload.access_token || !payload.user) return null;
    const expiresIn = Number(payload.expires_in) || 3600;
    return {
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expires_at: payload.expires_at ? Number(payload.expires_at) : Math.floor(Date.now() / 1000) + expiresIn,
      user: {
        id: payload.user.id,
        email: payload.user.email || ""
      }
    };
  }

  function authHeaders(withBearer) {
    const h = {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json"
    };
    if (withBearer && session && session.access_token) {
      h.Authorization = `Bearer ${session.access_token}`;
    }
    return h;
  }

  function restHeaders(extra) {
    return Object.assign(
      {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session ? session.access_token : ""}`,
        "Content-Type": "application/json"
      },
      extra || {}
    );
  }

  async function parseError(res) {
    try {
      const data = await res.json();
      return data.error_description || data.msg || data.message || data.error || `HTTP ${res.status}`;
    } catch (_) {
      return `HTTP ${res.status}`;
    }
  }

  async function refreshSession() {
    if (!session || !session.refresh_token) return false;
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: authHeaders(false),
        body: JSON.stringify({ refresh_token: session.refresh_token })
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          saveSession(null);
          setStatus("signed_out", "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.");
        }
        return false;
      }
      const next = normalizeSession(await res.json());
      if (!next) return false;
      saveSession(next);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function ensureFreshToken() {
    if (!session || !session.access_token) return false;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!session.expires_at || session.expires_at - nowSec < 60) {
      return await refreshSession();
    }
    return true;
  }

  async function authedFetch(url, options) {
    const ok = await ensureFreshToken();
    if (!ok) throw new Error("AUTH_EXPIRED");
    let res = await fetch(url, { ...options, headers: restHeaders(options && options.headers) });
    if (res.status === 401) {
      const refreshed = await refreshSession();
      if (!refreshed) throw new Error("AUTH_EXPIRED");
      res = await fetch(url, { ...options, headers: restHeaders(options && options.headers) });
    }
    return res;
  }

  function sanitizeStateForCloud(st) {
    if (!st || typeof st !== "object") return null;
    return {
      config: st.config,
      meters: Array.isArray(st.meters) ? st.meters : [],
      adjustments: st.adjustments && typeof st.adjustments === "object" ? st.adjustments : {},
      viewMonth: Number(st.viewMonth) || 12,
      viewYear: Number(st.viewYear) || 2026,
      entryMonth: Number(st.entryMonth) || 12,
      entryYear: Number(st.entryYear) || 2026
    };
  }

  async function fetchCloudRow() {
    const uid = encodeURIComponent(session.user.id);
    const res = await authedFetch(`${TABLE_URL}?user_id=eq.${uid}&select=user_id,state,schema_version,updated_at`, {
      method: "GET"
    });
    if (!res.ok) throw new Error(await parseError(res));
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
  }

  async function pushToCloud(localState) {
    const clean = sanitizeStateForCloud(localState);
    if (!clean) throw new Error("Dữ liệu trên máy không hợp lệ.");
    const res = await authedFetch(`${TABLE_URL}?on_conflict=user_id`, {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=representation" },
      body: JSON.stringify({
        user_id: session.user.id,
        state: clean,
        schema_version: 1
      })
    });
    if (!res.ok) throw new Error(await parseError(res));
    const rows = await res.json();
    const row = Array.isArray(rows) && rows.length ? rows[0] : null;
    const cloudTs = (row && row.updated_at) || new Date().toISOString();
    meta.pendingSync = false;
    meta.localDirtyAt = null;
    meta.lastSyncedAt = new Date().toISOString();
    meta.cloudUpdatedAt = cloudTs;
    meta.lastUserId = session.user.id;
    meta.lastSyncError = null;
    saveMeta();
    return row;
  }

  function applyCloudRow(row) {
    if (!row || !row.state || typeof row.state !== "object") return false;
    const st = row.state;
    if (!st.config || !Array.isArray(st.config.rooms) || !Array.isArray(st.meters)) return false;
    callbacks.onRemoteState(st);
    meta.pendingSync = false;
    meta.localDirtyAt = null;
    meta.lastSyncedAt = new Date().toISOString();
    meta.cloudUpdatedAt = row.updated_at || new Date().toISOString();
    meta.lastUserId = session.user.id;
    meta.lastSyncError = null;
    meta.hasLocalEdits = true;
    saveMeta();
    return true;
  }

  async function runSync({ mode = "auto", silent = false } = {}) {
    if (!session || !session.access_token || !session.user) {
      setStatus("signed_out", null);
      return { ok: false, reason: "signed_out" };
    }
    if (!navigator.onLine) {
      setStatus(meta.pendingSync ? "pending" : "synced", null);
      return { ok: false, reason: "offline" };
    }
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
      setStatus("syncing", null);
      try {
        const cloudRow = await fetchCloudRow();
        const sameUser = meta.lastUserId === session.user.id;
        const hasLocal = Boolean(callbacks.hasLocalData() || meta.hasLocalEdits);

        if (!cloudRow) {
          // Brand new cloud account -> upload current local state immediately
          await pushToCloud(callbacks.getState());
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã sao lưu dữ liệu lên đám mây!");
          return { ok: true, action: "pushed_initial" };
        }

        const cloudMs = Date.parse(cloudRow.updated_at || "") || 0;
        const knownCloudMs = Date.parse(meta.cloudUpdatedAt || "") || 0;

        if (mode === "force_push") {
          await pushToCloud(callbacks.getState());
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã tải dữ liệu lên đám mây!");
          return { ok: true, action: "pushed" };
        }

        if (mode === "force_pull") {
          applyCloudRow(cloudRow);
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã tải dữ liệu mới nhất từ đám mây!");
          return { ok: true, action: "pulled" };
        }

        // First login on this browser into an existing cloud account
        if (mode === "login") {
          if (hasLocal && (!sameUser || !meta.cloudUpdatedAt)) {
            const useCloud = confirm(
              `Tài khoản ${session.user.email} đã có bản sao lưu trên đám mây (cập nhật lúc ${fmtVnTime(cloudRow.updated_at)}).\n\n` +
              `• Bấm OK để TẢI dữ liệu từ đám mây về máy này.\n` +
              `• Bấm Hủy để GIỮ dữ liệu đang có trên máy này và ghi đè lên đám mây.`
            );
            if (useCloud) {
              applyCloudRow(cloudRow);
              setStatus("synced", null);
              callbacks.showToast("Đã đồng bộ dữ liệu từ đám mây!");
              return { ok: true, action: "pulled" };
            }
            await pushToCloud(callbacks.getState());
            setStatus("synced", null);
            callbacks.showToast("Đã lưu bản trên máy lên đám mây!");
            return { ok: true, action: "pushed" };
          }
          if (sameUser && meta.pendingSync) {
            if (cloudMs <= knownCloudMs || !knownCloudMs) {
              await pushToCloud(callbacks.getState());
              setStatus("synced", null);
              callbacks.showToast("Đã đẩy thay đổi chưa đồng bộ lên đám mây!");
              return { ok: true, action: "pushed" };
            }
            const useCloud = confirm(
              `Cả máy này và đám mây đều có thay đổi mới (đám mây lúc ${fmtVnTime(cloudRow.updated_at)}).\n\n` +
              `• Bấm OK để TẢI bản đám mây.\n` +
              `• Bấm Hủy để GHI ĐÈ bằng bản trên máy này.`
            );
            if (useCloud) {
              applyCloudRow(cloudRow);
              setStatus("synced", null);
              callbacks.showToast("Đã tải bản đám mây!");
              return { ok: true, action: "pulled" };
            }
            await pushToCloud(callbacks.getState());
            setStatus("synced", null);
            callbacks.showToast("Đã ghi đè đám mây bằng bản trên máy!");
            return { ok: true, action: "pushed" };
          }
          // Fresh device or clean local state -> silently pull cloud state!
          applyCloudRow(cloudRow);
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã tải dữ liệu từ đám mây!");
          return { ok: true, action: "pulled" };
        }

        // Regular auto/manual sync
        if (meta.pendingSync) {
          if (sameUser && cloudMs > knownCloudMs && knownCloudMs > 0) {
            const useCloud = confirm(
              `Dữ liệu trên đám mây vừa được sửa từ thiết bị khác (${fmtVnTime(cloudRow.updated_at)}).\n\n` +
              `• Bấm OK để TẢI bản đám mây mới nhất.\n` +
              `• Bấm Hủy để GIỮ bản trên máy này và ghi đè lên đám mây.`
            );
            if (useCloud) {
              applyCloudRow(cloudRow);
              setStatus("synced", null);
              if (!silent) callbacks.showToast("Đã tải bản đám mây mới nhất!");
              return { ok: true, action: "pulled" };
            }
          }
          await pushToCloud(callbacks.getState());
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã đồng bộ lên đám mây!");
          return { ok: true, action: "pushed" };
        }

        // No pending local edits -> pull if cloud is newer (or first time seeing this row)
        if (!sameUser || cloudMs > knownCloudMs) {
          applyCloudRow(cloudRow);
          setStatus("synced", null);
          if (!silent) callbacks.showToast("Đã cập nhật dữ liệu mới từ đám mây!");
          return { ok: true, action: "pulled" };
        }

        meta.lastSyncedAt = new Date().toISOString();
        meta.lastSyncError = null;
        saveMeta();
        setStatus("synced", null);
        if (!silent) callbacks.showToast("Dữ liệu đã ở bản mới nhất!");
        return { ok: true, action: "up_to_date" };
      } catch (err) {
        if (err && err.message === "AUTH_EXPIRED") {
          setStatus("signed_out", "Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.");
          if (!silent) callbacks.showToast("Phiên đăng nhập hết hạn, hãy đăng nhập lại.");
          return { ok: false, reason: "auth_expired" };
        }
        const msg = translateError(err && err.message);
        setStatus(meta.pendingSync ? "pending" : "error", msg);
        if (!silent) callbacks.showToast(msg);
        return { ok: false, reason: "error", error: msg };
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  }

  function markLocalChanged() {
    meta.hasLocalEdits = true;
    if (session && session.access_token) {
      meta.pendingSync = true;
      meta.localDirtyAt = new Date().toISOString();
      saveMeta();
      if (!navigator.onLine) {
        setStatus("pending", null);
        return;
      }
      clearTimeout(pushTimer);
      setStatus("pending", null);
      pushTimer = setTimeout(() => {
        runSync({ mode: "auto", silent: true });
      }, 700);
    } else {
      saveMeta();
    }
  }

  async function signIn(email, password) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: "Vui lòng nhập đầy đủ email và mật khẩu." };
    }
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: authHeaders(false),
        body: JSON.stringify({ email: cleanEmail, password })
      });
      if (!res.ok) {
        return { ok: false, error: translateError(await parseError(res)) };
      }
      const next = normalizeSession(await res.json());
      if (!next) {
        return { ok: false, error: "Không nhận được phiên đăng nhập từ máy chủ." };
      }
      saveSession(next);
      meta.lastSyncError = null;
      saveMeta();
      await runSync({ mode: "login", silent: false });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: translateError(err && err.message) };
    }
  }

  async function signUp(email, password) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { ok: false, error: "Vui lòng nhập đầy đủ email và mật khẩu." };
    }
    if (password.length < 6) {
      return { ok: false, error: "Mật khẩu phải từ 6 ký tự trở lên." };
    }
    try {
      const redirectTo = `${window.location.origin}${window.location.pathname}`;
      const res = await fetch(`${SUPABASE_URL}/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: "POST",
        headers: authHeaders(false),
        body: JSON.stringify({ email: cleanEmail, password })
      });
      if (!res.ok) {
        return { ok: false, error: translateError(await parseError(res)) };
      }
      const data = await res.json();
      // If Supabase confirms automatically, access_token is returned immediately
      if (data && data.access_token && data.user) {
        saveSession(normalizeSession(data));
        meta.lastSyncError = null;
        saveMeta();
        await runSync({ mode: "login", silent: false });
        return { ok: true, needsConfirmation: false };
      }
      // When email confirmation is enabled (default), Supabase returns user with empty identities if already registered
      if (data && Array.isArray(data.identities) && data.identities.length === 0) {
        return { ok: false, error: "Email này đã đăng ký rồi. Hãy bấm ĐĂNG NHẬP." };
      }
      return {
        ok: true,
        needsConfirmation: true,
        message: `Đã gửi email xác nhận tới ${cleanEmail}. Mở hộp thư (hoặc thư rác), bấm liên kết xác nhận rồi quay lại đây bấm ĐĂNG NHẬP.`
      };
    } catch (err) {
      return { ok: false, error: translateError(err && err.message) };
    }
  }

  async function signOut() {
    clearTimeout(pushTimer);
    if (session && session.access_token && navigator.onLine) {
      try {
        await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
          method: "POST",
          headers: authHeaders(true)
        });
      } catch (_) {
        // ignore logout network errors
      }
    }
    saveSession(null);
    meta.pendingSync = false;
    meta.lastSyncError = null;
    saveMeta();
    setStatus("signed_out", null);
    callbacks.showToast("Đã đăng xuất. Dữ liệu trên máy vẫn được giữ nguyên.");
  }

  function init(opts) {
    callbacks = Object.assign(callbacks, opts || {});

    window.addEventListener("online", () => {
      if (session && session.access_token) {
        runSync({ mode: "auto", silent: true });
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && session && session.access_token && navigator.onLine) {
        const now = Date.now();
        if (now - lastPullAttemptAt > 15000) {
          lastPullAttemptAt = now;
          runSync({ mode: "auto", silent: true });
        }
      }
    });

    if (session && session.access_token && session.user) {
      setStatus(meta.pendingSync ? "pending" : "synced", null);
      lastPullAttemptAt = Date.now();
      runSync({ mode: "auto", silent: true });
    } else {
      setStatus("signed_out", null);
    }
  }

  window.CloudSync = {
    init,
    signIn,
    signUp,
    signOut,
    syncNow: () => runSync({ mode: "auto", silent: false }),
    markLocalChanged,
    getInfo: getPublicInfo,
    fmtVnTime
  };
})();
