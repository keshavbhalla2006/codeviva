import { Navigate, Route, Routes } from 'react-router-dom';
import { homeFor, useAuth } from './context/AuthContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import InstructorDashboard from './pages/instructor/Dashboard.jsx';
import NewAssignment from './pages/instructor/NewAssignment.jsx';
import AssignmentDetail from './pages/instructor/AssignmentDetail.jsx';
import Report from './pages/instructor/Report.jsx';
import StudentDashboard from './pages/student/Dashboard.jsx';
import SubmitWork from './pages/student/SubmitWork.jsx';
import Viva from './pages/student/Viva.jsx';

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
          <Route path="/instructor/reports/:sessionId" element={<Report />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute role="student" />}>
        <Route element={<Layout />}>
          <Route path="/student" element={<StudentDashboard />} />
          <Route path="/student/assignments/:id" element={<SubmitWork />} />
          <Route path="/student/viva/:submissionId" element={<Viva />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}