import type { EventDetail, EventListItem, Paginated } from '@campuspass/shared';
import { apiDelete, apiGet, apiPatch, apiPost } from './api';

export type EventManagementAction = 'publish' | 'unpublish' | 'cancel';

/**
 * Shared event-management API conventions. Admin and organizer screens use the
 * same operations, but each client remains pinned to its own protected API
 * namespace so organizer pages can never fall back to administrator endpoints.
 */
export function createEventManagementApi(basePath: '/admin/events' | '/organizer/events') {
  const eventPath = (id: string) => `${basePath}/${id}`;

  return {
    basePath,

    list(query?: URLSearchParams) {
      const search = query?.toString();
      return apiGet<Paginated<EventListItem>>(`${basePath}${search ? `?${search}` : ''}`);
    },

    detail(id: string) {
      return apiGet<{ event: EventDetail }>(eventPath(id));
    },

    create(payload: unknown) {
      return apiPost<{ event: EventDetail }>(basePath, payload);
    },

    update(id: string, payload: unknown) {
      return apiPatch<{ event: EventDetail }>(eventPath(id), payload);
    },

    setStatus(id: string, action: EventManagementAction) {
      return apiPatch<{ event: EventDetail }>(`${eventPath(id)}/${action}`);
    },

    remove(id: string) {
      return apiDelete<{ id: string; deleted: boolean }>(eventPath(id));
    },

    uploadPoster(id: string, body: FormData) {
      return apiPost<{ posterUrl: string }>(`${eventPath(id)}/poster`, body);
    },

    removePoster(id: string) {
      return apiDelete<{ posterUrl: null }>(`${eventPath(id)}/poster`);
    },
  };
}

export type EventManagementApi = ReturnType<typeof createEventManagementApi>;

export const adminEventApi = createEventManagementApi('/admin/events');
export const organizerEventApi = createEventManagementApi('/organizer/events');
