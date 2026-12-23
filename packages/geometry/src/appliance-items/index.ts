// EZD-3034: `@ezdraft/geometry/appliance-items`, the items an appliance creates (cabinets/created-items.ts), on their
// own subpath so the editor's builders that read them do not take the cabinets index (and its placement messages).
export * from '../cabinets/created-items';
