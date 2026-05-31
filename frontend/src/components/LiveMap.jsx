import React, { useEffect, useState, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { mapAPI } from '../services/api';
import { connectSocket } from '../services/socket';

// Create custom icons
const createIcon = (color) => {
  return L.divIcon({
    className: 'custom-icon',
    html: `<div style="background-color: ${color}; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 5px rgba(0,0,0,0.5);"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
};

const policeIcon = createIcon('#3b82f6'); // Blue
const cameraIcon = createIcon('#64748b'); // Slate
const alertIcon = createIcon('#ef4444'); // Red

export default function LiveMap() {
  const [data, setData] = useState({ officers: [], cameras: [], active_sightings: [] });
  const mapRef = useRef(null);

  const loadData = async () => {
    try {
      const res = await mapAPI.getLiveState();
      setData(res.data);
    } catch (err) {
      console.error('Error fetching map data:', err);
    }
  };

  useEffect(() => {
    loadData();
    const socket = connectSocket();
    
    socket.on('new_sighting', (sighting) => {
      setData(prev => ({
        ...prev,
        active_sightings: [sighting, ...prev.active_sightings].slice(0, 50)
      }));
    });

    socket.on('camera_status_changed', ({ camera_id, status }) => {
      setData(prev => ({
        ...prev,
        cameras: prev.cameras.map(c => c.id === camera_id ? { ...c, online_status: status } : c)
      }));
    });

    const interval = setInterval(loadData, 30000); // Polling as fallback
    return () => {
      clearInterval(interval);
      socket.off('new_sighting');
      socket.off('camera_status_changed');
    };
  }, []);

  // Center map based on some logic, or default to a fixed point.
  const center = [51.505, -0.09];

  // Helper component to auto-focus map on markers
  function MapFocus({ cameras, sightings }) {
    const map = useMap();
    useEffect(() => {
      const points = [];
      cameras.forEach(c => { if(c.lat) points.push([Number(c.lat), Number(c.lng)]); });
      sightings.forEach(s => { if(s.lat) points.push([Number(s.lat), Number(s.lng)]); });
      
      if (points.length > 0) {
        const bounds = L.latLngBounds(points);
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
      }
    }, [cameras, sightings, map]);
    return null;
  }

  return (
    <div style={{ height: '500px', width: '100%', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border)' }}>
      <MapContainer center={center} zoom={13} style={{ height: '100%', width: '100%' }} ref={mapRef}>
        {/* Dark mode tiles for premium aesthetic */}
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
        />
        
        <MapFocus cameras={data.cameras} sightings={data.active_sightings} />
        
        {/* Render Cameras */}
        {data.cameras.map((cam, idx) => (
          cam.lat ? (
            <Marker key={`cam-${cam.id || idx}`} position={[cam.lat, cam.lng]} icon={cameraIcon}>
              <Popup>
                <div style={{ color: '#000' }}>
                  <strong>{cam.name}</strong><br/>
                  Zone: {cam.zone_name}<br/>
                  Status: {cam.online_status}
                </div>
              </Popup>
            </Marker>
          ) : null
        ))}



        {/* Render Active Sightings */}
        {data.active_sightings.map((s, idx) => (
          s.lat ? (
            <React.Fragment key={`sight-${s.id || idx}`}>
              <Marker position={[s.lat, s.lng]} icon={alertIcon}>
                <Popup>
                  <div style={{ color: '#000', width: '200px' }}>
                    <strong>🚨 Sighting!</strong><br/>
                    Criminal: {s.criminal_name}<br/>
                    Camera: {s.camera_name}<br/>
                    <img 
                      src={`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/sightings/${s.id || s.sighting_id}/image`} 
                      alt="snapshot" 
                      style={{width: '100%', borderRadius: '4px', marginTop: '5px'}}
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  </div>
                </Popup>
              </Marker>
              <Circle center={[s.lat, s.lng]} radius={5000} pathOptions={{ color: 'red', fillColor: 'red', fillOpacity: 0.1 }} />
            </React.Fragment>
          ) : null
        ))}
      </MapContainer>
    </div>
  );
}
