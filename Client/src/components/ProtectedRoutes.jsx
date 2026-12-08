import { Link, Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export default function ProtectedRoute({ roles }) {
  const { user, loading, authError, checkAuth } = useAuth();

  if (loading) {
    return (
      <div className="loading-screen">
        Loading workspace...
      </div>
    );
  }

  if (authError) {
    return (
      <main className="min-h-screen grid place-items-center bg-bg p-5">
        <section
          className="card w-full max-w-lg p-6 text-center"
          role="alert"
        >
          <h1 className="text-token text-xl font-bold">Can’t connect to WorkSpace</h1>
          <p className="text-muted text-sm">{authError}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button type="button" className="btn-primary" onClick={checkAuth}>
              Retry connection
            </button>
            <Link className="btn-secondary" to="/login">
              Go to sign in
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <Outlet />;
}
