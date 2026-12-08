import mongoose from 'mongoose';

// The website landing page ("/"). The web app holds the default content; only what the admin saved lives here.
const schema = new mongoose.Schema(
    { key: { type: String, unique: true, default: 'default' }, content: { type: mongoose.Schema.Types.Mixed, default: null } },
    { collection: 'website_landing_page', timestamps: true, minimize: false },
);

export const LandingPage = mongoose.model('WebsiteLandingPage', schema);
