import { randomUUID } from 'node:crypto';
import type {
  NewPlaceRecord,
  NewSavedPlaceRecord,
  PlaceRecord,
  PlacesStore,
  SavedPlaceRecord,
} from '../../src/modules/places/types.js';

interface StoredSavedPlace extends SavedPlaceRecord {
  userId: string;
}

/** In-memory PlacesStore for unit/API tests; mirrors the Prisma contract. */
export class MemoryPlacesStore implements PlacesStore {
  readonly places: PlaceRecord[] = [];
  readonly saved: StoredSavedPlace[] = [];

  addCampusPlace(input: {
    name: string;
    category: string | null;
    lat: number;
    lng: number;
  }): PlaceRecord {
    const record: PlaceRecord = {
      id: randomUUID(),
      name: input.name,
      category: input.category,
      lat: input.lat,
      lng: input.lng,
      source: 'SEED',
      queryKey: null,
      createdAt: new Date(),
    };
    this.places.push(record);
    return record;
  }

  async findCampusPlaces(query: string, limit: number): Promise<PlaceRecord[]> {
    const needle = query.toLowerCase();
    return this.places
      .filter(
        (place) =>
          place.source === 'SEED' &&
          (place.name.toLowerCase().includes(needle) ||
            (place.category?.toLowerCase().includes(needle) ?? false)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  async findCachedSearch(queryKey: string, limit: number): Promise<PlaceRecord[]> {
    return this.places
      .filter((place) => place.source === 'GEOCODE_CACHE' && place.queryKey === queryKey)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }

  async replaceCachedSearch(
    queryKey: string,
    places: NewPlaceRecord[],
  ): Promise<PlaceRecord[]> {
    for (let index = this.places.length - 1; index >= 0; index -= 1) {
      const place = this.places[index];
      if (place?.source === 'GEOCODE_CACHE' && place.queryKey === queryKey) {
        this.places.splice(index, 1);
      }
    }
    return places.map((place, index) => this.insertCached(place, queryKey, index));
  }

  async findCachedReverse(queryKey: string): Promise<PlaceRecord | null> {
    const matches = this.places
      .filter((place) => place.source === 'GEOCODE_CACHE' && place.queryKey === queryKey)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return matches[0] ?? null;
  }

  async insertCachedReverse(queryKey: string, place: NewPlaceRecord): Promise<PlaceRecord> {
    for (let index = this.places.length - 1; index >= 0; index -= 1) {
      const existing = this.places[index];
      if (existing?.source === 'GEOCODE_CACHE' && existing.queryKey === queryKey) {
        this.places.splice(index, 1);
      }
    }
    return this.insertCached(place, queryKey, 0);
  }

  async listCampusPlaces(limit: number): Promise<PlaceRecord[]> {
    return this.places
      .filter((place) => place.source === 'SEED')
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit);
  }

  async listSavedPlaces(userId: string): Promise<SavedPlaceRecord[]> {
    return this.saved
      .filter((place) => place.userId === userId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map(({ id, label, lat, lng, createdAt }) => ({ id, label, lat, lng, createdAt }));
  }

  async replaceSavedPlaces(
    userId: string,
    places: NewSavedPlaceRecord[],
  ): Promise<SavedPlaceRecord[]> {
    for (let index = this.saved.length - 1; index >= 0; index -= 1) {
      if (this.saved[index]?.userId === userId) this.saved.splice(index, 1);
    }
    const created: StoredSavedPlace[] = places.map((place, index) => ({
      id: randomUUID(),
      userId,
      label: place.label,
      lat: place.lat,
      lng: place.lng,
      createdAt: new Date(Date.now() + index),
    }));
    this.saved.push(...created);
    return created.map(({ id, label, lat, lng, createdAt }) => ({
      id,
      label,
      lat,
      lng,
      createdAt,
    }));
  }

  private insertCached(
    place: NewPlaceRecord,
    queryKey: string,
    index: number,
  ): PlaceRecord {
    const record: PlaceRecord = {
      id: randomUUID(),
      name: place.name,
      category: place.category,
      lat: place.lat,
      lng: place.lng,
      source: 'GEOCODE_CACHE',
      queryKey,
      createdAt: new Date(Date.now() + index),
    };
    this.places.push(record);
    return record;
  }
}
