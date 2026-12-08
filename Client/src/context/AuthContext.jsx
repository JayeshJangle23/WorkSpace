import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from "react";

import api from "../api/axios";

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState("");

  const checkAuth = useCallback(async () => {
    setLoading(true);
    setAuthError("");
    try {
      const res = await api.get("/auth/me");

      setUser(res.data.user || null);
    } catch (error) {
      setUser(null);
      if (error.response?.status !== 401) {
        setAuthError(
          error.code === "ECONNABORTED"
            ? "The server took too long to respond. Check the API and database, then retry."
            : error.response?.data?.message ||
                "Cannot reach the API. Check that the backend is running and VITE_API_URL is correct.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  const login = async (email, password) => {
    setAuthError("");
    const res = await api.post("/auth/login", {
      email,
      password,
    });

    setUser(res.data.user);

    return res.data;
  };

  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      setUser(null);
      window.location.assign("/login");
    }
  };

  const value = {
    user,
    loading,
    authError,
    login,
    logout,
    checkAuth,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      "useAuth must be used inside AuthProvider"
    );
  }

  return context;
};
