import { Navigate, Route, Routes } from 'react-router-dom';
import { homeFor, useAuth } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ComingSoon from './pages/ComingSoon.jsx';
import InstructorDashboard from './pages/instructor/Dashboard.jsx';
import NewAssignment from './pages/instructor/NewAssignment.jsx';
import AssignmentDetail from './pages/instructor/AssignmentDetail.jsx';
import StudentDashboard from './pages/student/Dashboard.jsx';
import SubmitWork from './pages/student/SubmitWork.jsx';

function Home() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <Navigate to={user ? homeFor(user) : '/login'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route element={<ProtectedRoute role="instructor" />}>
        <Route element={<Layout />}>
          <Route path="/instructor" element={<InstructorDashboard />} />
          <Route path="/instructor/assignments/new" element={<NewAssignment />} />
          <Route path="/instructor/assignments/:id" element={<AssignmentDetail />} />
          <Route
            path="/instructor/reports/:sessionId"
            element={<ComingSoon title="Viva report" backTo="/instructor" backLabel="Back to assignments" />}
          />
        </Route>
      </Route>

      <Route element={<ProtectedRoute role="student" />}>
        <Route element={<Layout />}>
          <Route path="/student" element={<StudentDashboard />} />
          <Route path="/student/assignments/:id" element={<SubmitWork />} />
          <Route
            path="/student/viva/:submissionId"
            element={<ComingSoon title="Viva" backTo="/student" backLabel="Back to my assignments" />}
          />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}