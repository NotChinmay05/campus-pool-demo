import { randomUUID } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  NewPlaceRecord,
  NewSavedPlaceRecord,
  PlaceRecord,
  PlacesStore,
  SavedPlaceRecord,
  StoredPlaceSource,
} from './types.js';

interface PlaceRow {
  id: string;
  name: string;
  category: string | null;
  lat: number;
  lng: number;
  source: string;
  query_key: string | null;
  created_at: Date;
}

interface SavedPlaceRow {
  id: string;
  label: string;
  lat: number;
  lng: number;
  createdAt: Date;
}

const PLACE_COLUMNS = `
  id, name, category,
  ST_Y(geom) AS lat, ST_X(geom) AS lng,
  source, query_key, created_at
`;

function toPlaceRecord(row: PlaceRow): PlaceRecord {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    lat: row.lat,
    lng: row.lng,
    source: row.source as StoredPlaceSource,
    queryKey: row.query_key,
    createdAt: row.created_at,
  };
}

function toSavedPlaceRecord(row: SavedPlaceRow): SavedPlaceRecord {
  return {
    id: row.id,
    label: row.label,
    lat: row.lat,
    lng: row.lng,
    createdAt: row.createdAt,
  };
}

/** `%` and `_` in user input stay literal inside the ILIKE pattern. */
function likePattern(query: string): string {
  const escaped = query.toLowerCase().replace(/[\\%_]/g, (character) => `\\${character}`);
  return `%${escaped}%`;
}

export class PrismaPlacesStore implements PlacesStore {
  constructor(private readonly prisma: PrismaClient) {}

  async findCampusPlaces(query: string, limit: number): Promise<PlaceRecord[]> {
    const pattern = likePattern(query);
    const rows = await this.prisma.$queryRaw<PlaceRow[]>`
      SELECT ${Prisma.raw(PLACE_COLUMNS)}
      FROM places
      WHERE source = 'SEED'
        AND (
          name ILIKE ${pattern} ESCAPE '\\'
          OR category ILIKE ${pattern} ESCAPE '\\'
        )
      ORDER BY name ASC
      LIMIT ${limit}
    `;
    return rows.map(toPlaceRecord);
  }

  async findCachedSearch(queryKey: string, limit: number): Promise<PlaceRecord[]> {
    const rows = await this.prisma.$queryRaw<PlaceRow[]>`
      SELECT ${Prisma.raw(PLACE_COLUMNS)}
      FROM places
      WHERE source = 'GEOCODE_CACHE' AND query_key = ${queryKey}
      ORDER BY created_at ASC
      LIMIT ${limit}
    `;
    return rows.map(toPlaceRecord);
  }

  async replaceCachedSearch(
    queryKey: string,
    places: NewPlaceRecord[],
  ): Promise<PlaceRecord[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        DELETE FROM places WHERE source = 'GEOCODE_CACHE' AND query_key = ${queryKey}
      `;
      const stored: PlaceRecord[] = [];
      for (const place of places) {
        const rows = await tx.$queryRaw<PlaceRow[]>`
          INSERT INTO places (id, name, category, geom, source, query_key, created_at, updated_at)
          VALUES (
            ${randomUUID()}::uuid,
            ${place.name},
            ${place.category},
            ST_SetSRID(ST_MakePoint(${place.lng}, ${place.lat}), 4326),
            'GEOCODE_CACHE',
            ${queryKey},
            now(),
            now()
          )
          RETURNING ${Prisma.raw(PLACE_COLUMNS)}
        `;
        const row = rows[0];
        if (row) stored.push(toPlaceRecord(row));
      }
      return stored;
    });
  }

  async findCachedReverse(queryKey: string): Promise<PlaceRecord | null> {
    const rows = await this.prisma.$queryRaw<PlaceRow[]>`
      SELECT ${Prisma.raw(PLACE_COLUMNS)}
      FROM places
      WHERE source = 'GEOCODE_CACHE' AND query_key = ${queryKey}
      ORDER BY created_at DESC
      LIMIT 1
    `;
    const row = rows[0];
    return row ? toPlaceRecord(row) : null;
  }

  async insertCachedReverse(queryKey: string, place: NewPlaceRecord): Promise<PlaceRecord> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        DELETE FROM places WHERE source = 'GEOCODE_CACHE' AND query_key = ${queryKey}
      `;
      const rows = await tx.$queryRaw<PlaceRow[]>`
        INSERT INTO places (id, name, category, geom, source, query_key, created_at, updated_at)
        VALUES (
          ${randomUUID()}::uuid,
          ${place.name},
          ${place.category},
          ST_SetSRID(ST_MakePoint(${place.lng}, ${place.lat}), 4326),
          'GEOCODE_CACHE',
          ${queryKey},
          now(),
          now()
        )
        RETURNING ${Prisma.raw(PLACE_COLUMNS)}
      `;
      const row = rows[0];
      if (!row) throw new Error('cached reverse place insert returned no row');
      return toPlaceRecord(row);
    });
  }

  async listCampusPlaces(limit: number): Promise<PlaceRecord[]> {
    const rows = await this.prisma.$queryRaw<PlaceRow[]>`
      SELECT ${Prisma.raw(PLACE_COLUMNS)}
      FROM places
      WHERE source = 'SEED'
      ORDER BY name ASC
      LIMIT ${limit}
    `;
    return rows.map(toPlaceRecord);
  }

  async listSavedPlaces(userId: string): Promise<SavedPlaceRecord[]> {
    const rows = await this.prisma.savedPlace.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toSavedPlaceRecord);
  }

  async replaceSavedPlaces(
    userId: string,
    places: NewSavedPlaceRecord[],
  ): Promise<SavedPlaceRecord[]> {
    return this.prisma.$transaction(async (tx) => {
      await tx.savedPlace.deleteMany({ where: { userId } });
      for (const place of places) {
        await tx.savedPlace.create({
          data: { userId, label: place.label, lat: place.lat, lng: place.lng },
        });
      }
      const rows = await tx.savedPlace.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      });
      return rows.map(toSavedPlaceRecord);
    });
  }
}
