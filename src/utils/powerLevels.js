import * as Matrix from 'matrix-js-sdk'
import Client from '../client.js'

const PRE_V12_ROOM_VERSIONS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']

export function hasPrivilegedCreators (roomVersion) {
  return Boolean(roomVersion) && !PRE_V12_ROOM_VERSIONS.includes(roomVersion)
}

export function getRoomCreators (room) {
  if (!hasPrivilegedCreators(room.getVersion())) return new Set()
  const creators = new Set()
  const creator = room.getCreator()
  if (creator) creators.add(creator)
  const createEvent = room.getLiveTimeline().getState(Matrix.EventTimeline.FORWARDS)
    .getStateEvents(Matrix.EventType.RoomCreate, '')
  const additionalCreators = createEvent?.getContent()?.additional_creators
  if (Array.isArray(additionalCreators)) {
    for (const userId of additionalCreators) creators.add(userId)
  }
  return creators
}

export async function inheritedRoomPermissions (parentRoom) {
  const myUserId = Client.client.getUserId()
  const roomState = parentRoom.getLiveTimeline().getState(Matrix.EventTimeline.FORWARDS)
  const powerLevels = roomState.getStateEvents(Matrix.EventType.RoomPowerLevels, '')?.getContent()
  const users = Object.assign({}, powerLevels?.users)
  const parentCreators = getRoomCreators(parentRoom)

  let defaultRoomVersion
  try {
    const capabilities = await Client.client.getCapabilities()
    defaultRoomVersion = capabilities?.['m.room_versions']?.default
  } catch {}

  if (hasPrivilegedCreators(defaultRoomVersion)) {
    const additionalCreators = [...parentCreators].filter(userId => userId !== myUserId)
    delete users[myUserId]
    for (const userId of additionalCreators) delete users[userId]
    return {
      ...(additionalCreators.length > 0 && { creation_content: { additional_creators: additionalCreators } }),
      ...(Object.keys(users).length > 0 && { power_level_content_override: { users } })
    }
  }
  for (const userId of parentCreators) users[userId] = 100
  users[myUserId] = 100
  return {
    power_level_content_override: { users }
  }
}
