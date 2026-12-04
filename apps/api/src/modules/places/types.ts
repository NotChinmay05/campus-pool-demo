/** Storage contracts for places. Keep Prisma types out of the service. */

export type StoredPlaceSource = 'SEED' | 'GEOCODE_CACHE';

export interface PlaceRecord {
  id: string;
  name: string;
  category: string | null;
  lat: number;
  lng: number;
  source: StoredPlaceSource;
  queryKey: string | null;
  createdAt: Date;
}

export interface NewPlaceRecord {
  name: string;
  category: string | null;
  lat: number;
  lng: number;
  queryKey: string | null;
}

export interface SavedPlaceRecord {
  id: string;
  label: string;
  lat: number;
  lng: number;
  createdAt: Date;
}

export interface NewSavedPlaceRecord {
  label: string;
  lat: number;
  lng: number;
}

export interface PlacesStore {
  /** Seeded campus places matching the query, name-ordered. */
  findCampusPlaces(query: string, limit: number): Promise<PlaceRecord[]>;
  /** Cached geocoder results for one normalised query. */
  findCachedSearch(queryKey: string, limit: number): Promise<PlaceRecord[]>;
  /** Replaces the cached results for a query key in one transaction. */
  replaceCachedSearch(queryKey: string, places: NewPlaceRecord[]): Promise<PlaceRecord[]>;
  findCachedReverse(queryKey: string): Promise<PlaceRecord | null>;
  insertCachedReverse(queryKey: string, place: NewPlaceRecord): Promise<PlaceRecord>;
  listCampusPlaces(limit: number): Promise<PlaceRecord[]>;
  listSavedPlaces(userId: string): Promise<SavedPlaceRecord[]>;
  replaceSavedPlaces(
    userId: string,
    places: NewSavedPlaceRecord[],
  ): Promise<SavedPlaceRecord[]>;
}
