const dateFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

function parseDate(value: string) {
  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
}

export function formatDate(value: string | null | undefined, fallback = "Not merged") {
  if (!value) {
    return fallback;
  }

  const parsed = parseDate(value);
  return parsed ? dateFormatter.format(parsed) : value;
}

export function formatDateTime(value: string | null | undefined, fallback = "Unknown") {
  if (!value) {
    return fallback;
  }

  const parsed = parseDate(value);
  return parsed ? dateTimeFormatter.format(parsed) : value;
}
