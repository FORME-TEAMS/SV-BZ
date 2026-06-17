const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const bookingsRoute = read('routes/bookings.js');
const locationBookingsRoute = read('routes/locationBookings.js');
const scheduleFrontend = read('public/schedule.js');
const locationBookingFrontend = read('public/location-booking.js');
const locationBookingAdmin = read('public/location-booking-admin.js');
const pkg = JSON.parse(read('package.json'));

assert.ok(bookingsRoute.includes('function scheduleCityMeta'), 'workshifts route should centralize schedule city metadata');
assert.ok(bookingsRoute.includes('...scheduleCityMeta(req, cityScope)'), 'schedule range response should expose applied city metadata');
assert.ok(bookingsRoute.includes("res.status(403).json({ error: 'Нет доступа к выбранному городу' })"), 'workshifts source should reject unauthorized city metadata requests');

assert.ok(locationBookingsRoute.includes('function locationBookingCityMeta'), 'location bookings route should centralize city metadata');
assert.ok(locationBookingsRoute.includes('...locationBookingCityMeta()'), 'location booking responses should expose city metadata');

assert.ok(scheduleFrontend.includes('scheduleCityMetaLabel'), 'schedule frontend should render applied city metadata near source status');
assert.ok(scheduleFrontend.includes('cityScopeLabel: data.cityScopeLabel'), 'schedule frontend should pass response city metadata into source status');
assert.ok(locationBookingFrontend.includes('locationBookingCityMeta'), 'public location booking page should keep city metadata state');
assert.ok(locationBookingFrontend.includes('город: ${locationBookingCityLabel()}'), 'public location booking status should mention applied city');
assert.ok(locationBookingAdmin.includes('locationBookingAdminCityMeta'), 'admin location booking page should keep city metadata state');
assert.ok(locationBookingAdmin.includes('город: ${locationBookingAdminCityLabel()}'), 'admin location booking status should mention applied city');

assert.ok(pkg.scripts.test.includes('tests/locationBookingsWorkshiftsCityMeta.test.js'), 'npm test should include city metadata regression');
