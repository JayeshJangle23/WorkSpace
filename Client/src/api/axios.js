import axios from "axios";

const api = axios.create({
  baseURL:
    import.meta.env.VITE_API_URL ||
    "http://localhost:3000/api",

  timeout: 15000,

  headers: {
    "Content-Type": "application/json",
  },

  withCredentials: true,
});

api.interceptors.response.use(
  (response) => response,

  (error) => {
    const isAuthCheck = error.config?.url?.replace(/\/+$/, "").endsWith("/auth/me");
    if (error.response?.status === 401 && !isAuthCheck) {
      
      if (window.location.pathname !== "/login") {
        window.location.assign("/login");
      }
    }

    return Promise.reject(error);
  }
);

export default api;
