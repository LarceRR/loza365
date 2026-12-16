export function serializeMessage<T extends { sequence: bigint }>(message: T) {
  return { ...message, sequence: message.sequence.toString() };
}
