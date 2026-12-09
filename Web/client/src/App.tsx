import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./app/AuthContext";
import { Navbar } from "./components/Navbar";
import { CoachingPage } from "./pages/CoachingPage";
import { DevicesPage } from "./pages/DevicesPage";
import { HomePage } from "./pages/HomePage";
import { LiveHubPage } from "./pages/LiveHubPage";
import { MatchDetailPage } from "./pages/MatchDetailPage";
import { ProfilePage } from "./pages/ProfilePage";
import { ScoutingPage } from "./pages/ScoutingPage";

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <div className="min-h-screen bg-[#090d16] text-slate-100">
          <Navbar />
          <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/coaching" element={<CoachingPage />} />
              <Route path="/live" element={<LiveHubPage />} />
              <Route path="/devices" element={<DevicesPage />} />
              <Route path="/demo" element={<MatchDetailPage mode="demo" />} />
              <Route path="/matches/:userMatchId" element={<MatchDetailPage mode="owned" />} />
              <Route path="/r/:shareId" element={<MatchDetailPage mode="shared" />} />
              <Route path="/scouting" element={<ScoutingPage />} />
            </Routes>
          </main>
        </div>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
