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
      { title: "Food Delivery", text: "Order from your favorite restaurants and get it delivered fast.", button: "Order Now", link: "/food/user", image: "/landing/food-photo.webp", about: "Discover restaurants near you, pick your favourite dishes and get them delivered to your doorstep. Search by dish or cuisine, switch on Veg Mode, and follow your order from the kitchen to your door.",
        features: [
          { title: "Restaurants near you", text: "See the places that deliver to your location, with their menus and prices." },
          { title: "Live order tracking", text: "Follow your delivery partner on the map until the food reaches you." },
          { title: "Veg Mode", text: "One switch shows only vegetarian food." },
          { title: "Easy payments", text: "Pay online or choose cash where it is available." },
        ],
        howToUse: [{ title: "Set your delivery location" }, { title: "Pick a restaurant and add dishes" }, { title: "Pay and place the order" }, { title: "Track it to your door" }] },
      { title: "Marketplace", text: "Shop from trusted sellers and get the best deals.", button: "Shop Now", link: "/quick", image: "/landing/grocery.webp", about: "Shop everyday needs and more from sellers around you. Browse by category, add products to your cart and get them delivered without leaving home.",
        features: [
          { title: "Local sellers", text: "Buy from shops that serve your area." },
          { title: "Clear categories", text: "Find what you need quickly by category and search." },
          { title: "Order tracking", text: "Know where your order is until it arrives." },
          { title: "Easy payments", text: "Pay online or choose cash where it is available." },
        ],
        howToUse: [{ title: "Set your delivery location" }, { title: "Add products to your cart" }, { title: "Pay and place the order" }, { title: "Receive it at home" }] },
      { title: "Taxi Booking", text: "Book a ride anytime, anywhere in just a click.", button: "Book Ride", link: "/taxi", image: "/landing/taxi-3d.webp", about: "Book a ride for your daily travel. Choose your pickup and drop, select the vehicle that suits you and follow your ride on the map.",
        features: [
          { title: "Choose your vehicle", text: "Pick the ride type that fits your trip and budget." },
          { title: "Fare before you book", text: "See the estimated fare before you confirm." },
          { title: "Live ride tracking", text: "Watch your driver arrive and follow the trip on the map." },
          { title: "Driver details", text: "See who is picking you up and in which vehicle." },
        ],
        howToUse: [{ title: "Enter pickup and drop" }, { title: "Select a vehicle" }, { title: "Confirm the booking" }, { title: "Enjoy the ride" }] },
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
  "services.cards": { title: "", text: "", button: "Open", link: "", image: "", about: "", features: [], howToUse: [] },
  "services.cards.features": { title: "", text: "" },
  "services.cards.howToUse": { title: "" },
  "steps.items": { title: "" },
  "download.apps": { name: "", androidLink: "", iosLink: "" },
  "partner.cards": { title: "", text: "", link: "", image: "", appName: "", androidLink: "", iosLink: "" },
  "reviews.items": { name: "", city: "", text: "" },
};

/** Address of a service's own page, from its title. */
export const serviceSlug = (card) => String(card?.title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** Saved content over the defaults, section by section, so new fields keep working for old saves. */
export const mergeLanding = (saved) => {
  const data = Object.fromEntries(Object.entries(DEFAULT_LANDING).map(([key, value]) => [key, { ...value, ...(saved?.[key] || {}) }]));
  data.services.cards = data.services.cards.map((card) => ({
    ...(DEFAULT_LANDING.services.cards.find((d) => d.link === card.link) || BLANK_ITEMS["services.cards"]),
    ...card,
  }));
  return data;
};
