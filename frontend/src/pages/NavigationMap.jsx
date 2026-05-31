import React, { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-routing-machine';
import 'leaflet-routing-machine/dist/leaflet-routing-machine.css';
import { officerAPI } from '../services/api';
import { toast } from 'react-toastify';

const createIcon = (color) => {
  return L.divIcon({
    className: 'custom-icon',
    html: `<div style="background-color: ${color}; width: 24px; height: 24px; border-radius: 50%; border: 3px solid white; box-shadow: 0 0 5px rgba(0,0,0,0.5);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
};

const officerIcon = createIcon('#3b82f6');
const destinationIcon = createIcon('#ef4444');

// Component to handle routing
function Routing({ source, destination, setRouteData }) {
  const map = useMap();

  useEffect(() => {
    if (!source || !destination) return;

    const routingControl = L.Routing.control({
      waypoints: [
        L.latLng(source.lat, source.lng),
        L.latLng(destination.lat, destination.lng)
      ],
      routeWhileDragging: false,
      addWaypoints: false,
      fitSelectedRoutes: true,
      showAlternatives: false,
      lineOptions: {
        styles: [{ color: '#3b82f6', weight: 6 }]
      },
      createMarker: () => null // We use our own markers
    }).on('routesfound', function (e) {
      const routes = e.routes;
      const summary = routes[0].summary;
      setRouteData({
        distance: (summary.totalDistance / 1000).toFixed(2),
        eta: Math.round(summary.totalTime / 60)
      });
    }).addTo(map);

    return () => map.removeControl(routingControl);
  }, [map, source, destination]);

  return null;
}

export default function NavigationMap() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [sighting, setSighting] = useState(null);
  const [officerPos, setOfficerPos] = useState(null);
  const [routeData, setRouteData] = useState({ distance: 0, eta: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    // 1. Verify token & get sighting details
    const init = async () => {
      try {
        const res = await officerAPI.getNavigation(token);
        setSighting(res.data.sighting);
        
        // 2. Start watching location
        if (navigator.geolocation) {
          navigator.geolocation.watchPosition(
            (pos) => {
              const newPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              setOfficerPos(newPos);
              // Update backend silently
              officerAPI.updateLocation(newPos.lat, newPos.lng).catch(console.error);
            },
            (err) => {
              setError('Location permission required for live navigation.');
            },
            { enableHighAccuracy: true, maximumAge: 0 }
          );
        } else {
          setError('Geolocation is not supported by this browser.');
        }
      } catch (err) {
        setError('Invalid or expired navigation token.');
      } finally {
        setLoading(false);
      }
    };
    init();
  }, [token]);

  const handleArrived = async () => {
    try {
      await officerAPI.arrived(sighting.id);
      toast.success('Marked as arrived. Alert resolved.');
      navigate('/login'); // Or dashboard if logged in
    } catch (err) {
      toast.error('Failed to mark as arrived');
    }
  };

  if (loading) return <div style={{ padding: '20px', color: '#fff' }}>Loading Navigation...</div>;
  if (error) return <div style={{ padding: '20px', color: '#ef4444' }}>{error}</div>;

  const destinationPos = { lat: sighting.lat || 0, lng: sighting.lng || 0 };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', background: '#0a0e27', color: '#fff' }}>
      
      {/* Top HUD */}
      <div style={{ padding: '15px 20px', background: '#1a1e3e', borderBottom: '1px solid #00d4ff33', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 1000, position: 'relative' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '18px', color: '#ff3366' }}>🚨 Target: {sighting.criminal_name}</h2>
          <div style={{ fontSize: '14px', color: '#00d4ff', marginTop: '4px' }}>
            {routeData.distance > 0 ? `${routeData.distance} km remaining • ETA: ${routeData.eta} mins` : 'Calculating route...'}
          </div>
        </div>
        <button onClick={handleArrived} style={{ background: '#34d399', color: '#000', border: 'none', padding: '10px 20px', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
          Mark as Arrived
        </button>
      </div>

      {/* Map */}
      <div style={{ flex: 1, position: 'relative' }}>
        {officerPos ? (
          <MapContainer center={[officerPos.lat, officerPos.lng]} zoom={15} style={{ height: '100%', width: '100%' }}>
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
              attribution='&copy; OSM contributors'
            />
            
            <Marker position={[officerPos.lat, officerPos.lng]} icon={officerIcon}>
              <Popup>You are here</Popup>
            </Marker>
            
            <Marker position={[destinationPos.lat, destinationPos.lng]} icon={destinationIcon}>
              <Popup>Target Location</Popup>
            </Marker>

            <Routing source={officerPos} destination={destinationPos} setRouteData={setRouteData} />
          </MapContainer>
        ) : (
          <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            Waiting for GPS signal...
          </div>
        )}
      </div>

      {/* Bottom Panel */}
      <div style={{ padding: '15px 20px', background: '#1a1e3e', borderTop: '1px solid #00d4ff33', display: 'flex', gap: '15px', zIndex: 1000, position: 'relative' }}>
        {sighting.snapshot_image && (
          <img src={`data:image/jpeg;base64,${sighting.snapshot_image}`} alt="snapshot" style={{ width: '80px', height: '80px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #ef4444' }} />
        )}
        <div>
          <div style={{ fontWeight: 'bold' }}>{sighting.camera_name}</div>
          <div style={{ fontSize: '13px', color: '#ccc', marginTop: '4px' }}>{sighting.location}</div>
          <div style={{ fontSize: '12px', color: '#aaa', marginTop: '4px' }}>Detected at: {new Date(sighting.timestamp).toLocaleTimeString()}</div>
        </div>
      </div>

    </div>
  );
}
