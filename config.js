// Chaya Calicut settings.
//
// To turn on "Suggest a spot", fill in your Supabase project's URL and its
// PUBLISHABLE key (starts with sb_publishable_, or the legacy "anon" key).
// Both are safe to be public: the database only lets visitors ADD a
// suggestion, never read or change anything (see tools/supabase-setup.sql).
//
// NEVER put the SECRET key (sb_secret_... / service_role) in this file.
// Leave these empty to hide the "Suggest a spot" button.
window.CHAYA_CONFIG = {
  supabaseUrl: "",
  supabaseKey: "",
};
