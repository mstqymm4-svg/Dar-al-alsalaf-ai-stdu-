import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import MeetDashboard from "./pages/MeetDashboard";
import CreateMeetingPage from "./pages/CreateMeetingPage";
import JoinMeetingPage from "./pages/JoinMeetingPage";
import ScheduleMeetingPage from "./pages/ScheduleMeetingPage";
import MyMeetingsPage from "./pages/MyMeetingsPage";
import MeetingRoomPage from "./pages/MeetingRoomPage";

export default function MeetRoutes() {
  return (
    <Routes>
      <Route index element={<MeetDashboard />} />
      <Route path="create" element={<CreateMeetingPage />} />
      <Route path="join" element={<JoinMeetingPage />} />
      <Route path="schedule" element={<ScheduleMeetingPage />} />
      <Route path="my-meetings" element={<MyMeetingsPage />} />
      <Route path="meeting/:meetingId" element={<MeetingRoomPage />} />
      <Route path="*" element={<Navigate to="/meet" replace />} />
    </Routes>
  );
}
