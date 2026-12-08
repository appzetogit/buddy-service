// Default content of the website landing page. The admin editor builds its form from this shape.
export const DEFAULT_LANDING = {
  brand: { name: "Buddy", highlight: "Service", logoImage: "/landing/logo.png", tagline: "Your Daily Partner", accentColor: "#6fb944" },
  hero: {
    badge: "One App • Multiple Services",
    title: "All Your Needs",
    titleLine2: "in",
    highlight: "One App",
    subtitle: "Order delicious food, shop amazing products, and book a ride — all with Buddy Service!",
    image: "/landing/hero-green.webp",
    trustText: "",
    androidLink: "",
    iosLink: "",
  },
  services: {
    show: true,
    eyebrow: "Our Services",
    title: "Explore Our",
    highlight: "Services",
    subtitle: "Everything you need, in one powerful app",
    cards: [
      { title: "Food Delivery", text: "Order from your favorite restaurants and get it delivered fast.", button: "Order Now", link: "/food/user", image: "/landing/food-photo.webp" },
      { title: "Marketplace", text: "Shop from trusted sellers and get the best deals.", button: "Shop Now", link: "/quick", image: "/landing/grocery.webp" },
      { title: "Taxi Booking", text: "Book a ride anytime, anywhere in just a click.", button: "Book Ride", link: "/taxi", image: "/landing/taxi-3d.webp" },
    ],
  },
  steps: {
    show: true,
    eyebrow: "How It Works",
    title: "Just 4 Simple Steps",
    subtitle: "Get started with Buddy Service in just a few taps!",
    image: "",
    items: [{ title: "Download Our App" }, { title: "Sign Up or Login" }, { title: "Choose Your Service" }, { title: "Enjoy the Service" }],
  },
  download: {
    show: true,
    title: "Download",
    highlight: "Buddy Service App",
    subtitle: "Get the app now and enjoy seamless services on the go!",
    image: "/landing/scooter.webp",
    apps: [
      { name: "User App", androidLink: "", iosLink: "" },
      { name: "Restaurant App", androidLink: "", iosLink: "" },
      { name: "Driver App", androidLink: "", iosLink: "" },
      { name: "Seller App", androidLink: "", iosLink: "" },
    ],
  },
  partner: {
    show: true,
    title: "Become a",
    highlight: "Partner",
    subtitle: "Grow with Buddy Service",
    text: "Join as a Restaurant, Seller, Delivery Partner or Taxi Driver. Register in our app and start earning.",
    cards: [
      { title: "Restaurant Partner", text: "Grow Your Food Business", link: "/food/restaurant/login", image: "/landing/kitchen.webp", appName: "Restaurant App", androidLink: "", iosLink: "" },
      { title: "Seller Partner", text: "Sell Your Products Online", link: "/seller/auth", image: "/landing/seller-box.webp", appName: "Seller App", androidLink: "", iosLink: "" },
      { title: "Delivery Partner", text: "Earn on Every Delivery", link: "/driver", image: "/landing/rider-3d.webp", appName: "Driver App", androidLink: "", iosLink: "" },
      { title: "Taxi Driver", text: "Earn with Every Ride", link: "/driver", image: "/landing/taxi-3d.webp", appName: "Driver App", androidLink: "", iosLink: "" },
    ],
  },
  reviews: {
    show: true,
    eyebrow: "What Our Users Say",
    title: "Loved by our users",
    subtitle: "Real people. Real experiences.",
    image: "/landing/happy.webp",
    // Empty on purpose: add only real customer reviews. The section stays hidden until there is one.
    items: [],
  },
  contact: { phone: "", email: "", address: "", facebook: "", instagram: "", youtube: "", twitter: "" },
  footer: { about: "Making your life easier, every day.", copyright: "© 2026 Buddy Service. All Rights Reserved." },
};

// One blank row of each list, for the admin "Add" button.
export const BLANK_ITEMS = {
  "services.cards": { title: "", text: "", button: "Open", link: "", image: "" },
  "steps.items": { title: "" },
  "download.apps": { name: "", androidLink: "", iosLink: "" },
  "partner.cards": { title: "", text: "", link: "", image: "", appName: "", androidLink: "", iosLink: "" },
  "reviews.items": { name: "", city: "", text: "" },
};

/** Saved content over the defaults, section by section, so new fields keep working for old saves. */
export const mergeLanding = (saved) =>
  Object.fromEntries(Object.entries(DEFAULT_LANDING).map(([key, value]) => [key, { ...value, ...(saved?.[key] || {}) }]));
