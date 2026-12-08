import { useEffect, useState } from "react";

import api from "../api/axios";

import AdminDashboard from "./dashboards/AdminDashboard";
import ManagerDashboard from "./dashboards/ManagerDashboard";
import EmployeeDashboard from "./dashboards/EmployeeDashboard";

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError("");

      const res = await api.get("/dashboard");

      const dashboardData =
        res.data.data || res.data;

      if (!dashboardData?.role) {
        throw new Error("Invalid dashboard response");
      }

      setData(dashboardData);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.message ||
        "Unable to load dashboard"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return (
      // <div className="loading-screen">
      //   Loading dashboard...
      // </div>
      <div className="min-h-screen bg-[#eef1ec] flex flex-col items-center justify-center">
      <div className="flex gap-4 [perspective:500px]">
        {[
          "bg-blue-500",
          "bg-violet-500",
          "bg-cyan-500"
        ].map((color, i) => (
          <div
            key={i}
            className={`w-7 h-7 rounded-lg ${color} shadow-xl animate-bounce`}
            style={{
              animationDelay: `${i * 180}ms`,
              transform: "rotateX(25deg) rotateY(-25deg)"
            }}
          />
        ))}
      </div>
      <h2 className="text-white font-bold text-2xl mt-12">
        Loading Dashboard
      </h2>
      <p className="text-gray-400 text-sm mt-3">
        Please wait while we prepare things
      </p>
    </div>
    );
  }

  if (error) {
    return (
      <div className="error-message">
        {error}

        <button
          className="primary-button"
          onClick={loadDashboard}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  switch (data.role) {
    case "ADMIN":
      return <AdminDashboard data={data} />;

    case "MANAGER":
      return <ManagerDashboard data={data} />;

    case "EMPLOYEE":
      return <EmployeeDashboard data={data} />;

    default:
      return (
        <div className="error-message">
          Unauthorized role
        </div>
      );
  }
}
