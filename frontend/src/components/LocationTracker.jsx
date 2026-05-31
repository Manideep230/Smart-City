import { useEffect } from 'react';
import { officerAPI } from '../services/api';

export default function LocationTracker() {
  useEffect(() => {
    const user = JSON.parse(localStorage.getItem('cw_user') || '{}');
    const token = localStorage.getItem('cw_token');
    
    // Only track if logged in as policeman
    if (!token || user.role !== 'policeman') return;

    let watchId;
    if (navigator.geolocation) {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          officerAPI.updateLocation(pos.coords.latitude, pos.coords.longitude)
            .catch(err => console.error('Background location update failed:', err));
        },
        (err) => console.warn('Geolocation error:', err),
        { enableHighAccuracy: true, maximumAge: 30000, timeout: 27000 }
      );
    }

    return () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  return null;
}
