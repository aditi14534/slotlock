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
        <div className="min-h-screen bg-slate-50 text-slate-900">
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
