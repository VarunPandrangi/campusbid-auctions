import axios from "axios";

const BASE = process.env.REACT_APP_BACKEND_URL?.replace(/\/+$/, "") || "";

const api = axios.create({
  baseURL: `${BASE}/api`,
  withCredentials: true,
});

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("access_token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(null, async (err) => {
  if (err.response?.status === 401 && !err.config._retry) {
    err.config._retry = true;
    try {
      const { data } = await axios.post(
        `${BASE}/api/auth/refresh`,
        {},
        { withCredentials: true }
      );
      localStorage.setItem("access_token", data.access_token);
      err.config.headers.Authorization = `Bearer ${data.access_token}`;
      return api(err.config);
    } catch {
      localStorage.removeItem("access_token");
      window.location.href = "/login";
    }
  }
  return Promise.reject(err);
});

export default api;
