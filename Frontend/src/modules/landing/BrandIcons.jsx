// Store and social icons in their own brand colours.
const Svg = ({ children, className = "h-6 w-6" }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`}>{children}</svg>
);

export const GooglePlayIcon = (props) => (
  <Svg {...props}>
    <path fill="#00d2ff" d="M3.6 1.8c-.4.3-.6.8-.6 1.4v17.6c0 .6.2 1.1.6 1.4L13.7 12z" />
    <path fill="#00f076" d="M3.6 1.8 13.7 12l3.2-3.2L5.4 2.1c-.7-.5-1.3-.6-1.8-.3z" />
    <path fill="#ff3a44" d="M3.6 22.2c.5.3 1.1.2 1.8-.2l11.5-6.8-3.2-3.2z" />
    <path fill="#ffc400" d="m16.9 8.8-3.2 3.2 3.2 3.2 3.9-2.3c1.2-.7 1.2-1.1 0-1.8z" />
  </Svg>
);

export const AppleIcon = (props) => (
  <Svg {...props}>
    <path fill="currentColor" d="M16.4 12.8c0-2.5 2-3.7 2.1-3.7-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8-1.6 0-3.1 1-4 2.4-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3.1 2.4 1.3-.1 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4.9-1.4 1.3-2.7 1.3-2.7-.1 0-2.7-1-2.7-4zM14 5.4c.7-.8 1.1-2 1-3.1-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.6 2.9-1.4z" />
  </Svg>
);

export const FacebookIcon = (props) => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="12" fill="#1877f2" />
    <path fill="#fff" d="M13.4 23.9v-8.4h2.8l.4-3.3h-3.2v-2.1c0-.9.3-1.6 1.6-1.6h1.7V5.6c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.5H7.3v3.3h2.8v8.4c1.1.2 2.2.2 3.3 0z" />
  </Svg>
);

export const InstagramIcon = (props) => (
  <Svg {...props}>
    <defs>
      <radialGradient id="lp-ig" cx="30%" cy="107%" r="150%">
        <stop offset="0" stopColor="#fdf497" />
        <stop offset=".05" stopColor="#fdf497" />
        <stop offset=".45" stopColor="#fd5949" />
        <stop offset=".6" stopColor="#d6249f" />
        <stop offset=".9" stopColor="#285aeb" />
      </radialGradient>
    </defs>
    <rect width="24" height="24" rx="6" fill="url(#lp-ig)" />
    <g fill="none" stroke="#fff" strokeWidth="1.8">
      <rect x="4.5" y="4.5" width="15" height="15" rx="4.5" />
      <circle cx="12" cy="12" r="3.6" />
    </g>
    <circle cx="16.6" cy="7.4" r="1.2" fill="#fff" />
  </Svg>
);

export const YouTubeIcon = (props) => (
  <Svg {...props}>
    <rect y="3.5" width="24" height="17" rx="5" fill="#f00" />
    <path fill="#fff" d="m9.6 8.4 6.3 3.6-6.3 3.6z" />
  </Svg>
);

export const XIcon = (props) => (
  <Svg {...props}>
    <rect width="24" height="24" rx="6" fill="#000" />
    <path fill="#fff" d="M5 5h4.2l3.2 4.4L16.3 5h1.6l-4.8 5.5L19 19h-4.2l-3.4-4.7L7.3 19H5.7l5-5.8zm2.3 1.1 8.2 11.8h1.2L8.5 6.1z" />
  </Svg>
);
