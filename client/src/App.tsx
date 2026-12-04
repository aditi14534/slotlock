import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Navbar } from './components/Navbar';
import { AuthProvider } from './context/AuthContext';
import { BookingCheckoutPage } from './pages/BookingCheckoutPage';
import { ClinicBookingPage } from './pages/ClinicBookingPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-black bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(99,102,241,0.18),transparent_70%)] text-zinc-100">
          <Navbar />
          <main>
            <Routes>
              <Route path="/" element={<Navigate to="/c/apollo-dental" replace />} />
              <Route path="/c/:slug" element={<ClinicBookingPage />} />
              <Route path="/c/:slug/checkout/:bookingId" element={<BookingCheckoutPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}
