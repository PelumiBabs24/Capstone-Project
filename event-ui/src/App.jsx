import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext.jsx';
import { ProtectedRoute } from './auth/ProtectedRoute.jsx';
import { useAuth } from './auth/useAuth.js';
import { SiteLayout } from './components/SiteLayout.jsx';
import EventDetails from './pages/EventDetails.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import MyTickets from './pages/MyTickets.jsx';
import NotFound from './pages/NotFound.jsx';
import OrganizerDashboard from './pages/OrganizerDashboard.jsx';

function AttendeeTickets() {
  const { user } = useAuth();
  return <MyTickets key={user?.id ?? 'signed-out'} />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route element={<SiteLayout />}>
            <Route index element={<Home />} />
            <Route path="events/:id" element={<EventDetails />} />
            <Route path="login" element={<Login />} />
            <Route path="tickets" element={
              <ProtectedRoute role="attendee"><AttendeeTickets /></ProtectedRoute>
            } />
            <Route path="organizer" element={
              <ProtectedRoute role="organizer"><OrganizerDashboard /></ProtectedRoute>
            } />
            <Route path="not-found" element={<NotFound />} />
            <Route path="*" element={<Navigate to="/not-found" replace />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
