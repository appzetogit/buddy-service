import { useState, useEffect, useMemo, useRef } from "react"
import { useNavigate } from "react-router-dom"
import { MapPin, ArrowLeft, Search, Bike } from "lucide-react"
import { adminAPI } from "@food/api"
import { getGoogleMapsApiKey } from "@food/utils/googleMapsApiKey"
import { Loader } from "@googlemaps/js-api-loader"
import { subscribeAllDeliveryLocations } from "@food/realtimeTracking"
import { MarkerClusterer } from "@googlemaps/markerclusterer"
import DriverZoneStatus from "./DriverZoneStatus"
import { ago, driversOnMap } from "./driversOnMap"
// import bikeLogo from "@food/assets/bikelogo.png"
const bikeLogo = "/buddy-bike.png"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}


export default function DeliveryBoyViewMap() {
  const navigate = useNavigate()
  const mapRef = useRef(null)
  const mapInstanceRef = useRef(null)
  const zonesPolygonsRef = useRef([])
  const infoWindowsRef = useRef([])
  const deliveryBoyMarkersRef = useRef(new Map()) // driver id -> marker
  const clustererRef = useRef(null)
  const driverInfoRef = useRef(null)
  const drawRunRef = useRef(0)
  const rotatedIconCacheRef = useRef(new Map()) // Cache for rotated bike icons
  
  const [googleMapsApiKey, setGoogleMapsApiKey] = useState("")
  const [mapLoading, setMapLoading] = useState(true)
  const [zones, setZones] = useState([])
  const [deliveryBoys, setDeliveryBoys] = useState([])
  const [driverStatus, setDriverStatus] = useState(null)
  const mapDrivers = useMemo(() => driversOnMap(driverStatus, deliveryBoys), [driverStatus, deliveryBoys])
  const deliveryMetaByIdRef = useRef(new Map())
  const [loading, setLoading] = useState(true)
  const [locationSearch, setLocationSearch] = useState("")
  const autocompleteInputRef = useRef(null)
  const autocompleteRef = useRef(null)

  useEffect(() => {
    fetchZones()
    fetchDeliveryPartnerDirectory()
    loadGoogleMaps()

    const unsubscribeRealtime = subscribeAllDeliveryLocations(
      (deliveryNode) => {
        const nextDeliveryBoys = Object.entries(deliveryNode || {})
          .map(([deliveryId, payload]) => {
            const location = payload?.location || {}
            const lat = Number(location?.lat)
            const lng = Number(location?.lng)
            const isOnline =
              location?.isOnline === true ||
              location?.status === "online" ||
              location?.status === "busy"

            if (!isOnline || !Number.isFinite(lat) || !Number.isFinite(lng)) {
              return null
            }

            const meta = deliveryMetaByIdRef.current.get(String(deliveryId)) || {}

            return {
              _id: String(deliveryId),
              name: meta.name || meta.fullName || "Delivery Partner",
              phone: meta.phone || "N/A",
              availability: {
                isOnline: true,
                currentLocation: {
                  type: "Point",
                  coordinates: [lng, lat],
                  heading: Number(location?.heading) || 0,
                  speed: Number(location?.speed) || 0,
                  lastUpdate: Number(location?.timestamp || location?.last_updated) || Date.now()
                },
                lastLocationUpdate: Number(location?.timestamp || location?.last_updated) || Date.now()
              }
            }
          })
          .filter(Boolean)

        setDeliveryBoys(nextDeliveryBoys)
        setLoading(false)
      },
      (error) => {
        debugError("Firebase delivery listener failed:", error)
      }
    )

    return () => {
      if (typeof unsubscribeRealtime === "function") unsubscribeRealtime()
    }
  }, [])

  // Initialize Places Autocomplete when map is loaded
  useEffect(() => {
    if (!mapLoading && mapInstanceRef.current && autocompleteInputRef.current && window.google?.maps?.places && !autocompleteRef.current) {
      const autocomplete = new window.google.maps.places.Autocomplete(autocompleteInputRef.current, {
        componentRestrictions: { country: 'in' }
      })
      
      autocomplete.addListener('place_changed', () => {
        const place = autocomplete.getPlace()
        if (place.geometry && place.geometry.location && mapInstanceRef.current) {
          const location = place.geometry.location
          mapInstanceRef.current.setCenter(location)
          mapInstanceRef.current.setZoom(12)
          setLocationSearch(place.formatted_address || place.name || "")
        }
      })
      
      autocompleteRef.current = autocomplete
    }
  }, [mapLoading])

  // Draw zones when map and data are ready
  useEffect(() => {
    if (!mapLoading && mapInstanceRef.current && window.google) {
      if (zones.length > 0) {
        drawAllZonesOnMap(window.google, mapInstanceRef.current)
      }
    }
  }, [zones, mapLoading])

  // Apart from the zones: redrawing those refits the map, which would undo the admin's zoom on every update.
  useEffect(() => {
    if (!mapLoading && mapInstanceRef.current && window.google) {
      drawDeliveryBoyMarkers(window.google, mapInstanceRef.current).catch(error => {
        debugError("Error drawing delivery boy markers:", error)
      })
    }
  }, [mapLoading, mapDrivers])

  const fetchZones = async () => {
    try {
      setLoading(true)
      const response = await adminAPI.getZones({ limit: 1000 })
      if (response.data?.success && response.data.data?.zones) {
        setZones(response.data.data.zones)
      }
    } catch (error) {
      debugError("Error fetching zones:", error)
      setZones([])
    } finally {
      setLoading(false)
    }
  }

  const fetchDeliveryPartnerDirectory = async () => {
    try {
      const response = await adminAPI.getDeliveryPartners({
        limit: 1000,
        status: "approved",
        isActive: true,
        includeAvailability: false
      })

      if (response.data?.success && response.data.data?.deliveryPartners) {
        const nextMap = new Map()
        response.data.data.deliveryPartners.forEach((boy) => {
          const boyId =
            boy?._id ||
            boy?.id ||
            boy?.deliveryId ||
            boy?.fullData?._id ||
            boy?.fullData?.id

          if (!boyId) return

          nextMap.set(String(boyId), {
            name: boy?.name || boy?.fullData?.name || "Delivery Partner",
            fullName: boy?.fullName || boy?.fullData?.fullName || "",
            phone: boy?.phone || boy?.fullData?.phone || "N/A"
          })
        })
        deliveryMetaByIdRef.current = nextMap
      }
    } catch (error) {
      debugError("Error fetching delivery partner directory:", error)
    }
  }
  const loadGoogleMaps = async () => {
    try {
      const apiKey = await getGoogleMapsApiKey()
      setGoogleMapsApiKey(apiKey || "loaded")
      
      let retries = 0
      const maxRetries = 50
      
      while (!window.google && retries < maxRetries) {
        await new Promise(resolve => setTimeout(resolve, 100))
        retries++
      }

      if (window.google && window.google.maps) {
        initializeMap(window.google)
        return
      }

      if (apiKey) {
        const loader = new Loader({
          apiKey: apiKey,
          version: "weekly",
          libraries: ["places", "drawing", "geometry"]
        })

        const google = await loader.load()
        initializeMap(google)
      } else {
        setMapLoading(false)
      }
    } catch (error) {
      debugError("Error loading Google Maps:", error)
      setMapLoading(false)
    }
  }

  const initializeMap = (google) => {
    if (!mapRef.current) return

    const initialLocation = { lat: 20.5937, lng: 78.9629 }

    const map = new google.maps.Map(mapRef.current, {
      center: initialLocation,
      zoom: 5,
      mapTypeControl: true,
      mapTypeControlOptions: {
        style: google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
        position: google.maps.ControlPosition.TOP_RIGHT,
        mapTypeIds: [google.maps.MapTypeId.ROADMAP, google.maps.MapTypeId.SATELLITE]
      },
      zoomControl: true,
      streetViewControl: false,
      fullscreenControl: true,
      scrollwheel: true,
      gestureHandling: 'greedy',
      disableDoubleClickZoom: false,
    })

    mapInstanceRef.current = map
    setMapLoading(false)
  }

  // Draw all zones on the map
  const drawAllZonesOnMap = (google, map) => {
    if (!zones || zones.length === 0) {
      zonesPolygonsRef.current.forEach(polygon => {
        if (polygon) polygon.setMap(null)
      })
      zonesPolygonsRef.current = []
      return
    }

    zonesPolygonsRef.current.forEach(polygon => {
      if (polygon) polygon.setMap(null)
    })
    zonesPolygonsRef.current = []

    infoWindowsRef.current.forEach(infoWindow => {
      if (infoWindow) infoWindow.close()
    })
    infoWindowsRef.current = []

    const colors = [
      "#22c55e", "#16a34a", "#52525b", "#52525b",
      "#86efac", "#52525b", "#16a34a", "#16a34a",
    ]

    const bounds = new google.maps.LatLngBounds()

    zones.forEach((zone, index) => {
      if (!zone.coordinates || zone.coordinates.length < 3) return

      const path = zone.coordinates.map(coord => {
        const lat = typeof coord === 'object' ? (coord.latitude || coord.lat) : null
        const lng = typeof coord === 'object' ? (coord.longitude || coord.lng) : null
        if (lat === null || lng === null) return null
        const latLng = new google.maps.LatLng(lat, lng)
        bounds.extend(latLng)
        return latLng
      }).filter(Boolean)

      if (path.length < 3) return

      const color = colors[index % colors.length]

      const polygon = new google.maps.Polygon({
        paths: path,
        strokeColor: color,
        strokeOpacity: 0.8,
        strokeWeight: 2,
        fillColor: color,
        fillOpacity: 0.25,
        editable: false,
        draggable: false,
        clickable: true,
        zIndex: 1
      })

      polygon.setMap(map)
      zonesPolygonsRef.current.push(polygon)

      const infoWindow = new google.maps.InfoWindow({
        content: `
          <div style="padding: 12px; min-width: 200px;">
            <h3 style="margin: 0 0 8px 0; font-size: 16px; font-weight: 600; color: #1e293b;">
              ${zone.name || 'Unnamed Zone'}
            </h3>
            <div style="font-size: 13px; color: #64748b; line-height: 1.6;">
              <div style="margin-bottom: 4px;">
                <strong>Location:</strong> ${zone.serviceLocation || 'N/A'}
              </div>
              <div style="margin-bottom: 4px;">
                <strong>Unit:</strong> ${zone.unit || 'km'}
              </div>
              <div style="margin-bottom: 4px;">
                <strong>Points:</strong> ${zone.coordinates.length}
              </div>
              <div>
                <strong>Status:</strong> 
                <span style="color: ${zone.isActive ? '#16a34a' : '#52525b'}; font-weight: 600;">
                  ${zone.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
            </div>
          </div>
        `
      })

      polygon.addListener('click', () => {
        infoWindowsRef.current.forEach(iw => {
          if (iw && iw !== infoWindow) iw.close()
        })
        infoWindow.setPosition(path[0])
        infoWindow.open(map)
        infoWindowsRef.current.push(infoWindow)
      })
    })

    if (zones.length > 0) {
      map.fitBounds(bounds)
      const padding = { top: 50, right: 50, bottom: 50, left: 50 }
      map.fitBounds(bounds, padding)
    }
  }

  const focusZone = (zoneId) => {
    if (!mapInstanceRef.current || !window.google?.maps) return
    const picked = zones.filter((z) => zoneId === "all" || String(z._id) === zoneId)
    const bounds = new window.google.maps.LatLngBounds()
    picked.flatMap((z) => z.coordinates || []).forEach((c) => bounds.extend({ lat: c.latitude ?? c.lat, lng: c.longitude ?? c.lng }))
    if (!bounds.isEmpty()) mapInstanceRef.current.fitBounds(bounds, 50)
  }

  // Function to get rotated bike icon (similar to delivery app)
  const getRotatedBikeIcon = (heading = 0) => {
    // Round heading to nearest 5 degrees for caching
    const roundedHeading = Math.round(heading / 5) * 5
    const cacheKey = `${roundedHeading}`
    
    // Check cache first
    if (rotatedIconCacheRef.current.has(cacheKey)) {
      return Promise.resolve(rotatedIconCacheRef.current.get(cacheKey))
    }

    return new Promise((resolve) => {
      const img = new Image()
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas')
          const size = 50 // Icon size
          canvas.width = size
          canvas.height = size
          const ctx = canvas.getContext('2d')
          
          // Clear canvas
          ctx.clearRect(0, 0, size, size)
          
          // Move to center, rotate, then draw image
          ctx.save()
          ctx.translate(size / 2, size / 2)
          ctx.rotate((roundedHeading * Math.PI) / 180) // Convert degrees to radians
          ctx.drawImage(img, -size / 2, -size / 2, size, size)
          ctx.restore()
          
          // Get data URL and cache it
          const dataUrl = canvas.toDataURL()
          rotatedIconCacheRef.current.set(cacheKey, dataUrl)
          resolve(dataUrl)
        } catch (error) {
          debugWarn('?? Error rotating bike icon:', error)
          // Fallback to original image if rotation fails
          resolve(bikeLogo)
        }
      }
      img.onerror = () => {
        // Fallback to original image if loading fails
        resolve(bikeLogo)
      }
      img.src = bikeLogo
    })
  }

  const showDriverInfo = (google, map, driver) => {
    const line = (text, style) => Object.assign(document.createElement("div"), { textContent: text, style })
    const box = document.createElement("div")
    box.style = "padding:0 14px 12px 0"
    box.append(
      line(driver.name || "No name", "font-size:16px;font-weight:600;color:#1e293b;margin-bottom:4px"),
      line(`Phone: ${driver.phone || "N/A"}`, "font-size:13px;color:#475569"),
      line(`Location from: ${ago(driver.at)}`, "font-size:13px;color:#475569"),
    )
    driverInfoRef.current ||= new google.maps.InfoWindow({ pixelOffset: new google.maps.Size(0, -20) })
    driverInfoRef.current.setContent(box)
    driverInfoRef.current.setPosition({ lat: driver.lat, lng: driver.lng })
    driverInfoRef.current.open(map)
  }

  const focusDriver = (id) => {
    const driver = mapDrivers.find((d) => d.id === id)
    if (!driver || !mapInstanceRef.current || !window.google?.maps) return
    mapRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" })
    mapInstanceRef.current.setCenter({ lat: driver.lat, lng: driver.lng })
    mapInstanceRef.current.setZoom(17) // closer than the grouping below, so the bike itself shows
    showDriverInfo(window.google, mapInstanceRef.current, driver)
  }

  // One bike with the driver's name per online driver; bikes close together become a green circle with their count
  const drawDeliveryBoyMarkers = async (google, map) => {
    const run = ++drawRunRef.current
    const icons = await Promise.all(mapDrivers.map((d) => getRotatedBikeIcon(d.heading)))
    if (run !== drawRunRef.current) return // newer data is already being drawn

    clustererRef.current ||= new MarkerClusterer({
      map,
      renderer: {
        render: ({ count, position }) => new google.maps.Marker({
          position,
          title: `${count} drivers here, click to zoom in`,
          label: { text: String(count), color: "#ffffff", fontSize: "14px", fontWeight: "700" },
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 20, fillColor: "#15803d", fillOpacity: 1, strokeColor: "#ffffff", strokeWeight: 3 },
          zIndex: 1000 + count,
        }),
      },
    })

    const markers = deliveryBoyMarkersRef.current
    const ids = new Set(mapDrivers.map((d) => d.id))
    for (const id of [...markers.keys()]) if (!ids.has(id)) markers.delete(id)

    mapDrivers.forEach((driver, i) => {
      const options = {
        position: { lat: driver.lat, lng: driver.lng },
        title: driver.name,
        zIndex: 1000,
        icon: {
          url: icons[i],
          scaledSize: new google.maps.Size(50, 50),
          anchor: new google.maps.Point(25, 25),
          labelOrigin: new google.maps.Point(25, 58),
        },
        label: {
          text: `${driver.name || "No name"} (${ago(driver.at)})`,
          className: "rounded bg-white px-1.5 py-0.5 shadow",
          color: "#0f172a",
          fontSize: "12px",
          fontWeight: "600",
        },
      }
      let marker = markers.get(driver.id)
      if (marker) marker.setOptions(options)
      else markers.set(driver.id, (marker = new google.maps.Marker(options)))
      google.maps.event.clearListeners(marker, "click")
      marker.addListener("click", () => showDriverInfo(google, map, driver))
    })

    clustererRef.current.clearMarkers(true)
    clustererRef.current.addMarkers([...markers.values()])
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="p-4 lg:p-6">
        {/* Header */}
        <div className="flex items-center gap-4 mb-6">
          <button
            onClick={() => navigate("/admin/food/zone-setup")}
            className="p-2 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <ArrowLeft className="w-5 h-5 text-slate-600" />
          </button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-purple-500 flex items-center justify-center">
              <Bike className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Delivery Boy View</h1>
              <p className="text-sm text-slate-600">Drivers of each zone, who is online, and where they are</p>
            </div>
          </div>
        </div>

        {/* Search Bar */}
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-4 mb-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              ref={autocompleteInputRef}
              type="text"
              placeholder="Search location on map..."
              value={locationSearch}
              onChange={(e) => setLocationSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        <DriverZoneStatus onZoneSelect={focusZone} onDriverSelect={focusDriver} onData={setDriverStatus}>
        {/* Map Container */}
        <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-4">
          <div className="relative" style={{ height: "calc(100vh - 250px)", minHeight: "600px" }}>
            <div ref={mapRef} className="w-full h-full rounded-lg" />
            
            {mapLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100 rounded-lg">
                <div className="text-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
                  <p className="text-slate-600">Loading map...</p>
                </div>
              </div>
            )}

            {loading && !mapLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100 rounded-lg">
                <div className="text-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-4"></div>
                  <p className="text-slate-600">Loading data...</p>
                </div>
              </div>
            )}

            {!googleMapsApiKey && !mapLoading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100 rounded-lg">
                <div className="text-center p-6">
                  <MapPin className="w-12 h-12 text-slate-400 mx-auto mb-4" />
                  <p className="text-sm text-slate-600">Google Maps API key not found</p>
                </div>
              </div>
            )}

            {!loading && !mapLoading && zones.length === 0 && mapDrivers.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-100 rounded-lg">
                <div className="text-center p-6">
                  <MapPin className="w-12 h-12 text-slate-400 mx-auto mb-4" />
                  <p className="text-sm text-slate-600">No zones or delivery boys found</p>
                </div>
              </div>
            )}
          </div>

          {/* Legend */}
          {!mapLoading && (
            <div className="mt-4 p-4 bg-slate-50 rounded-lg border border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">Map Information</h3>
              <div className="text-xs text-slate-600 space-y-1">
                {zones.length > 0 && (
                  <p>
                    Click on any <span className="font-semibold text-blue-600">zone</span> on the map to view details. Total zones: <strong>{zones.length}</strong>
                  </p>
                )}
                <p>
                  {mapDrivers.length
                    ? <>Each bike is an online driver at the last location their app sent. A green circle with a number is that many drivers close together: click it to zoom in. Drivers on map: <strong>{mapDrivers.length}{driverStatus ? ` of ${driverStatus.online} online` : ""}</strong></>
                    : "No online driver has sent a location yet."}
                </p>
              </div>
            </div>
          )}
        </div>
        </DriverZoneStatus>
      </div>
    </div>
  )
}




