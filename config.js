// Site settings. The Firebase web config is meant to be public: Firestore security rules
// (firestore.rules) are what protect the data. Leave `firebase` as null to run in demo mode,
// where everything is saved in this browser only.
export const config = {
  firebase: null,
  // Google account that runs the bracket. Must match the email in firestore.rules.
  adminEmail: 'manuelcosta3692@gmail.com',
  event: {
    name: 'Miami Gardens Smash Night',
    start: '2026-12-27T19:00:00-05:00',
    end: '2026-12-28T00:30:00-05:00',
    dateText: 'Saturday, December 27',
    timeText: '7:00 PM ET',
    address: '18701 NW 52nd Ave, Miami Gardens, FL 33055',
    mapsUrl: 'https://www.google.com/maps/search/?api=1&query=18701%20NW%2052nd%20Ave%2C%20Miami%20Gardens%2C%20FL%2033055',
    buyIn: 20,
    expected: '6–10',
    station: 'Station 1',
  },
};
