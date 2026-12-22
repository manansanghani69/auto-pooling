import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const DRIVER_IDS = ['driver-1', 'driver-2', 'driver-3'];
const RACE_ROUNDS = 50;
const TRIP_TTL_SECONDS = 60;
const skip = process.env.REDIS_URL ? false : 'REDIS_URL is not set';

const { redisClient } = skip ? {} : await import('../common/redis.js');
const { acceptRide } = skip ? {} : await import('./service.js');

async function seedRequestedTrip() {
  const tripRequestId = randomUUID();
  const trip = {
    tripRequestId,
    riderId: 'rider-1',
    nearbyDrivers: DRIVER_IDS.map((driverId) => ({ driverId })),
    status: 'requested',
  };
  await redisClient.set(`trip:requested:${tripRequestId}`, JSON.stringify({ trip }), 'EX', TRIP_TTL_SECONDS);
  return tripRequestId;
}

async function readActiveTrip(tripRequestId) {
  return JSON.parse(await redisClient.get(`trip:active:${tripRequestId}`))?.trip ?? null;
}

after(() => redisClient?.disconnect());

test('acceptRide gives a trip to exactly one of several drivers accepting at once', { skip }, async () => {
  for (let round = 0; round < RACE_ROUNDS; round += 1) {
    const tripRequestId = await seedRequestedTrip();

    const results = await Promise.all(DRIVER_IDS.map((driverId) => acceptRide({ driverId, tripRequestId })));

    const winners = results.filter(Boolean);
    assert.equal(winners.length, 1);
    assert.equal((await readActiveTrip(tripRequestId)).driverId, winners[0].driverId);
  }
});

test('acceptRide returns null once the trip has been accepted', { skip }, async () => {
  const tripRequestId = await seedRequestedTrip();
  await acceptRide({ driverId: 'driver-1', tripRequestId });

  const lateResult = await acceptRide({ driverId: 'driver-2', tripRequestId });

  assert.equal(lateResult, null);
  assert.equal((await readActiveTrip(tripRequestId)).driverId, 'driver-1');
});

test('acceptRide keeps the trip open when an ineligible driver tries to accept', { skip }, async () => {
  const tripRequestId = await seedRequestedTrip();

  const ineligibleResult = await acceptRide({ driverId: 'far-away-driver', tripRequestId });
  const eligibleResult = await acceptRide({ driverId: 'driver-1', tripRequestId });

  assert.equal(ineligibleResult, null);
  assert.equal(eligibleResult.driverId, 'driver-1');
});
