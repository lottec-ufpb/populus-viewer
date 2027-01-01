import { h, Component, createRef, Fragment } from 'preact'
import Client from './client.js'
import * as Matrix from 'matrix-js-sdk'
import Location from './utils/location.js'
import Resource from './utils/resource.js'
import * as Icons from './icons.js'
import * as PopupMenu from './popUpMenu.js'
import Modal from './modal.js'
import CopyButton from './utils/copyButton.js'
import AvatarSelector from './avatarSelector.js'
import { mscLocation } from './constants.js'
import { getRoomCreators } from './utils/powerLevels.js'
import './styles/roomSettings.css'

export default class RoomSettings extends Component {
  constructor (props) {
    super(props)
    this.roomState = props.room.getLiveTimeline().getState(Matrix.EventTimeline.FORWARDS)
    this.resourceState = props.resource?.room.getLiveTimeline().getState(Matrix.EventTimeline.FORWARDS)

    this.initialJoinRule = this.roomState.getJoinRule()
    this.mayChangeJoinRule = this.roomState.maySendStateEvent(Matrix.EventType.RoomJoinRules, Client.client.getUserId())

    this.mayChangeAvatar = this.roomState.maySendStateEvent(Matrix.EventType.RoomAvatar, Client.client.getUserId())

    this.initialRoomName = props.room.name
    this.mayChangeRoomName = this.roomState.maySendStateEvent(Matrix.EventType.RoomName, Client.client.getUserId())

    this.initialRoomTopic = this.roomState.getStateEvents(Matrix.EventType.RoomTopic, '')?.getContent()?.topic
    this.mayChangeRoomTopic = this.roomState.maySendStateEvent(Matrix.EventType.RoomTopic, Client.client.getUserId())

    this.initialReadability = props.room.getHistoryVisibility()

    if (this.resourceState) {
      this.initialSpaceVisibility = this.resourceState.getStateEvents(Matrix.EventType.SpaceChild, props.room.roomId)?.getContent()?.via
        ? 'visible'
        : 'hidden'
      this.mayChangeSpaceVisibility = this.resourceState.maySendStateEvent(Matrix.EventType.SpaceChild, Client.client.getUserId())
    }

    this.restrictedAvailable = !['1', '2', '3', '4', '5', '6', '7'].includes(props.room.getVersion()) &&
        this.roomState.getStateEvents(Matrix.EventType.SpaceChild).length > 0

    this.mayChangeReadability = this.roomState.maySendStateEvent(Matrix.EventType.RoomHistoryVisibility, Client.client.getUserId())

    this.joinLink = `${window.location.protocol}//${window.location.hostname}${window.location.pathname}` +
      `?join=${encodeURIComponent(props.room.roomId)}&via=${Client.client.getDomain()}`
    this.creators = getRoomCreators(props.room)
    this.powerLevels = this.roomState.getStateEvents(Matrix.EventType.RoomPowerLevels, '')?.getContent()
    this.mayChangePowerLevels = this.roomState.maySendStateEvent(Matrix.EventType.RoomPowerLevels, Client.client.getUserId())

    // TODO: add a warning for the case where the powerLevels event is missing

    this.member = props.room.getMember(Client.client.getUserId())

    this.state = {
      previewUrl: props.room.getAvatarUrl(Client.client.getHomeserverUrl(), 400, 400, 'crop'),
      joinRule: this.initialJoinRule,
      roomName: this.initialRoomName,
      readability: this.initialReadability,
      spaceVisibility: this.initialSpaceVisibility,
      roomTopic: this.initialRoomTopic,
      users: Object.assign({}, this.powerLevels?.users),
      discovery: null,
      references: null,
      view: 'APPEARANCE'
    }
  }

  componentDidMount () {
    this.initialize()
    this.resizeObserver.observe(this.settingsForm.current)
    this.roomTopicTextarea.current.style.height = 'auto'
    this.roomTopicTextarea.current.style.height = `${this.roomTopicTextarea.current.scrollHeight}px`
  }

  componentWillUnmount () {
    this.resizeObserver.disconnect()
    clearTimeout(this.allowOverflow)
  }

  resizeObserver = new ResizeObserver(_ => this.resize())

  settingsFormWrapper = createRef()

  settingsForm = createRef()

  avatarSelector = createRef()

  roomTopicTextarea = createRef()

  async initialize () {
    let sendStatePowerLevel = 50
    if (this.powerLevels) {
      const pl = this.powerLevels?.state_default
      if (Number.isSafeInteger(pl)) sendStatePowerLevel = pl
    }
    if (this.member.powerLevel >= sendStatePowerLevel) this.mayChangeDiscovery = true
    // assume you can if you have 50 power---per advice from #matrix-spec, since this is implementation-dependent
    const discovery = await Client.client.getRoomDirectoryVisibility(this.props.room.roomId)
    this.initialDiscovery = discovery.visibility
    const references = this.roomState.getStateEvents(Matrix.EventType.SpaceParent)
    this.setState({ references, discovery: discovery.visibility })
  }

  resize = _ => {
    clearTimeout(this.allowOverflow)
    this.settingsFormWrapper.current.style.height = `${this.settingsForm.current.scrollHeight}px`
    // we pause and reactivate overflow to allow the popup menu to overflow the box.
    this.settingsFormWrapper.current.style.overflowY = 'hidden'
    this.allowOverflow = setTimeout(_ => { this.settingsFormWrapper.current.style.overflowY = 'visible' }, 250)
  }

  handleJoinRuleChange = e => this.setState({ joinRule: e.target.value })

  handleReadabilityChange = e => this.setState({ readability: e.target.value })

  handleSpaceVisibilityChange = e => this.setState({ spaceVisibility: e.target.value })

  handleNameInput = e => this.setState({ roomName: e.target.value })

  handleTopicInput = e => {
    this.setState({ roomTopic: e.target.value })
    this.roomTopicTextarea.current.style.height = 'auto'
    this.roomTopicTextarea.current.style.height = `${this.roomTopicTextarea.current.scrollHeight}px`
  }

  handleKeydown = e => e.stopPropagation() // don't go to global keypress handler

  handleDiscoveryChange = e => this.setState({ discovery: e.target.value })

  progressHandler = (progress) => this.setState({ progress })

  avatarUpdateHandler = () => this.setState({ avatarUpdated: true })

  roleToPowerLevel = role => role === 'admin'
    ? 100
    : role === 'mod'
      ? 50
      : 0 // should never be called on "custom" power level

  powerLevelsUpdated = _ =>
    !!this.state.invite ||
      !!this.state.ban ||
      !!this.state.kick ||
      !!this.state.redact ||
      !!this.state.events_default ||
      !!this.state[Matrix.EventType.SpaceChild] ||
      this.rolesUpdated()

  rolesUpdated = _ => {
    for (const user in this.state.users) {
      if (!(user in (this.powerLevels?.users || {}))) return true
      if (this.state.users[user] !== this.powerLevels?.users?.[user]) return true
    }
    for (const user in (this.powerLevels?.users || {})) {
      if (!(user in this.state.users)) return true
      if (this.state.users[user] !== this.powerLevels?.users?.[user]) return true
    }
    return false
  }

  handleSubmit = async e => {
    e.preventDefault()
    this.setState({ progress: 'updating settings...' })
    this.forceUpdate()
    if (this.state.discovery !== this.initialDiscovery) await Client.client.setRoomDirectoryVisibility(this.props.room.roomId, this.state.discovery).catch(this.raiseErr)
    if (this.state.joinRule !== this.initialJoinRule) {
      const allowList = this.props.resource
        ? [{ type: 'm.room_membership', room_id: this.props.resource.room.roomId }]
        : this.roomState.getStateEvents(Matrix.EventType.SpaceParent).map(ev => ({ type: 'm.room_membership', room_id: ev.getStateKey() }))
      const newRule = {
        join_rule: this.state.joinRule,
        ...(this.state.joinRule === 'restricted' && { allow: allowList })
      }
      await Client.client.sendStateEvent(this.props.room.roomId, Matrix.EventType.RoomJoinRules, newRule, '').catch(this.raiseErr)
    }
    if (this.state.spaceVisibility !== this.initialSpaceVisibility) this.state.spaceVisibility === 'visible' ? this.publishReferences() : this.hideReferences()
    if (this.state.roomName !== this.initialRoomName) await Client.client.setRoomName(this.props.room.roomId, this.state.roomName).catch(this.raiseErr)
    if (this.state.roomTopic !== this.initialRoomTopic) await Client.client.setRoomTopic(this.props.room.roomId, this.state.roomTopic).catch(this.raiseErr)
    if (this.state.readability !== this.initialReadability) {
      await Client.client.sendStateEvent(this.props.room.roomId, Matrix.EventType.RoomHistoryVisibility, {
        history_visibility: this.state.readability
      }).catch(this.raiseErr)
    }

    if (this.powerLevelsUpdated()) {
      const powerLevels = Object.assign({}, this.powerLevels)
      if (this.state.invite) powerLevels.invite = this.roleToPowerLevel(this.state.invite)
      if (this.state.ban) powerLevels.ban = this.roleToPowerLevel(this.state.ban)
      if (this.state.kick) powerLevels.kick = this.roleToPowerLevel(this.state.kick)
      if (this.state.redact) powerLevels.redact = this.roleToPowerLevel(this.state.redact)
      if (this.state.events_default) powerLevels.events_default = this.roleToPowerLevel(this.state.events_default)
      if (this.state[Matrix.EventType.SpaceChild]) {
        powerLevels.events = Object.assign({}, powerLevels.events, {
          [Matrix.EventType.SpaceChild]: this.roleToPowerLevel(this.state[Matrix.EventType.SpaceChild])
        })
      }
      if (this.rolesUpdated()) {
        powerLevels.users = Object.assign({}, this.state.users)
        for (const creator of this.creators) delete powerLevels.users[creator]
      }

      await Client.client.sendStateEvent(this.props.room.roomId, Matrix.EventType.RoomPowerLevels, powerLevels).catch(this.raiseErr)
    }

    await this.avatarSelector.current.uploadAvatar()

    Modal.hide()
  }

  raiseErr = _ => alert('Something went wrong. You may not have permission to adjust some of these settings.')

  publishReferences () {
    const theDomain = Client.client.getDomain()
    for (const reference of this.state.references) {
      const theLocation = new Location(reference)
      if (!theLocation.isValid()) continue
      const childContent = {
        via: [theDomain],
        [mscLocation]: theLocation.location
      }
      Client.client
        .sendStateEvent(theLocation.getParent(), Matrix.EventType.SpaceChild, childContent, this.props.room.roomId)
        .catch(e => alert(e))
    }
  }

  hideReferences () {
    for (const reference of this.state.references) {
      const theLocation = new Location(reference)
      if (!theLocation.isValid()) continue
      const childContent = {}
      Client.client
        .sendStateEvent(theLocation.getParent(), Matrix.EventType.SpaceChild, childContent, this.props.room.roomId)
        .catch(e => alert(e))
    }
  }

  showAppearance = _ => this.setState({ view: 'APPEARANCE' })

  showAccess = _ => this.setState({ view: 'ACCESS' })

  showLinks = _ => this.setState({ view: 'LINKS' })

  showRoles = _ => this.setState({ view: 'ROLES' })

  showPermissions = _ => this.setState({ view: 'PERMISSIONS' })

  setPowerLevelRole = (s, role) => this.setState({ [s]: role })

  setUsers = users => this.setState({ users })

  cancel = e => {
    e.preventDefault()
    Modal.hide()
  }

  render (props, state) {
    const updated = this.powerLevelsUpdated() ||
      this.state.discovery !== this.initialDiscovery ||
      this.state.joinRule !== this.initialJoinRule ||
      this.state.roomName !== this.initialRoomName ||
      this.state.roomTopic !== this.initialRoomTopic ||
      this.state.readability !== this.initialReadability ||
      this.state.spaceVisibility !== this.initialSpaceVisibility ||
      this.state.avatarUpdated

    return <Fragment>
      <div id="room-settings-select-view" class="select-view">
        <button onClick={this.showAppearance} data-current-button={state.view === 'APPEARANCE'}>Appearance</button>
        <button onClick={this.showAccess} data-current-button={state.view === 'ACCESS'}>Access</button>
        <button onClick={this.showRoles} data-current-button={state.view === 'ROLES'}>Roles</button>
        <button onClick={this.showPermissions} data-current-button={state.view === 'PERMISSIONS'}>Permissions</button>
        {props.joinLink ? <button onClick={this.showLinks} data-current-button={state.view === 'LINKS'}>Links</button> : null}
      </div>
      <div ref={this.settingsFormWrapper} id="room-settings-form-wrapper">
        <form
          ref={this.settingsForm}
          id="room-settings-form">
          {state.view === 'APPEARANCE'
            ? <Fragment>
              <AvatarSelector
                ref={this.avatarSelector}
                previewUrl={state.previewUrl}
                room={props.room}
                progressHandler={this.progressHandler}
                handleUpdate={this.avatarUpdateHandler}
              />
              <div class="room-settings-info" />
              <label htmlFor="room-name">Room Name</label>
              <input name="room-name"
                type="text"
                class="styled-input"
                value={state.roomName}
                disabled={!this.mayChangeRoomName}
                onkeydown={this.handleKeydown}
                onInput={this.handleNameInput}
              />
              <div class="room-settings-info" />
              <label class="top-aligned-label" htmlFor="room-topic">Topic</label>
              <textarea ref={this.roomTopicTextarea} name="room-topic"
                class="styled-input"
                value={state.roomTopic}
                disabled={!this.mayChangeRoomTopic}
                onkeydown={this.handleKeydown}
                onInput={this.handleTopicInput}
              />
              <div class="room-settings-info" />
            </Fragment>
            : state.view === 'ACCESS'
              ? <Fragment>
              <label htmlFor="discovery">Discovery</label>
              <select disabled={!state.discovery || !this.mayChangeDiscovery}
                class="styled-input"
                value={state.discovery}
                name="discovery"
                onchange={this.handleDiscoveryChange}>
                <option value="private">Private</option>
                <option value="public">Publicly Listed</option>
              </select>
              <div class="room-settings-info">
                {state.discovery === 'public'
                  ? 'the room will appear in room search results'
                  : 'the room will not appear in room search results'
                }
              </div>
              <label htmlFor="joinRule">Join Rule</label>
              <select class="styled-input" value={state.joinRule} name="joinRule" onchange={this.handleJoinRuleChange}>
                <option value="public">Public</option>
                <option value="invite">Invite-Only</option>
                <option disabled={!this.restrictedAvailable} value="restricted">Restricted</option>
              </select>
              <div class="room-settings-info">
                { state.joinRule === 'public'
                  ? 'anyone who can find the room may join'
                  : state.joinRule === 'invite'
                    ? 'an explicit invitation is required before joining'
                    : props.resource
                      ? 'only someone with access to the resource being annotated may join'
                      : 'only someone with access to a collection containing this resource may join'
                }
              </div>
              <label htmlFor="readability">Readability</label>
              <select class="styled-input" value={state.readability} disabled={!this.mayChangeReadability} name="readability" onchange={this.handleReadabilityChange}>
                <option value="shared">Members Only</option>
                <option value="world_readable">World Readable</option>
              </select>
              <div class="room-settings-info">
                {state.readability === 'world_readable'
                  ? "anyone can see what's happening in the room"
                  : "only room members can see what's happening in the room"
                }
              </div>
              { this.initialSpaceVisibility
                ? <Fragment>
                  <label htmlFor="spaceVisibility">Visibility</label>
                  <select class="styled-input" value={state.spaceVisibility} disabled={!this.mayChangeSpaceVisibility} name="spaceVisibility" onchange={this.handleSpaceVisibilityChange}>
                    <option value="visible">Visible </option>
                    <option value="hidden">Hidden</option>
                  </select>
                  <div class="room-settings-info">
                    {state.spaceVisibility === 'visible'
                      ? 'the annotation is visible to everyone'
                      : "the annotation is hidden unless you've already seen it"
                    }
                  </div>
                </Fragment>
                : null
              }
            </Fragment>
              : state.view === 'LINKS'
                ? <Fragment>
                <label>Join Link</label>
                <div class="room-settings-link-group">
                  <pre id="room-settings-join-link">{this.joinLink} </pre>
                  <CopyButton copy={this.joinLink}/>
                </div>
                <div class="room-settings-info">
                  Clicking this link will cause an attempt to join this room
                </div>
              </Fragment>
                : state.view === 'ROLES'
                  ? <Fragment>
                <CreatorList creators={this.creators} />
                <AdminList
                  initialUsers={this.powerLevels?.users || {}}
                  users={this.state.users}
                  creators={this.creators}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  member={this.member}
                  setUsers={this.setUsers}
                  room={props.room}
                />
                <ModList
                  initialUsers={this.powerLevels?.users || {}}
                  users={this.state.users}
                  creators={this.creators}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  member={this.member}
                  setUsers={this.setUsers}
                  room={props.room}
                />
                <OtherRoleList users={this.state.users} />
            </Fragment>
                  : state.view === 'PERMISSIONS'
                    ? <Fragment>
                <ConfigurePowerForKey
                  setPowerLevelRole={this.setPowerLevelRole}
                  powerLevels={this.powerLevels}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  powerKey="invite"
                  requiredRole={state.invite}
                  label="Invite"
                  member={this.member}
                  act="invite new members" />
                <ConfigurePowerForKey
                  setPowerLevelRole={this.setPowerLevelRole}
                  powerLevels={this.powerLevels}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  powerKey="kick"
                  label="Kick"
                  requiredRole={state.kick}
                  member={this.member}
                  act="remove users from the room" />
                <ConfigurePowerForKey
                  setPowerLevelRole={this.setPowerLevelRole}
                  powerLevels={this.powerLevels}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  powerKey="ban"
                  label="Ban"
                  requiredRole={state.ban}
                  member={this.member}
                  act="remove users and ban them from rejoining" />
                <ConfigurePowerForKey
                  setPowerLevelRole={this.setPowerLevelRole}
                  powerLevels={this.powerLevels}
                  mayChangePowerLevels={this.mayChangePowerLevels}
                  powerKey="redact"
                  label="Redact"
                  requiredRole={state.redact}
                  member={this.member}
                  act="remove any message from the room" />
                {props.room.getType() === Matrix.RoomType.Space
                  ? null
                  : <ConfigurePowerForKey
                      setPowerLevelRole={this.setPowerLevelRole}
                      powerLevels={this.powerLevels}
                      mayChangePowerLevels={this.mayChangePowerLevels}
                      powerKey="events_default"
                      label="Message"
                      requiredRole={state.events_default}
                      member={this.member}
                      act="send messages" />
                }
               { Resource.hasResource(props.room)
                 ? <ConfigurePowerForState
                      setPowerLevelRole={this.setPowerLevelRole}
                      powerLevels={this.powerLevels}
                      mayChangePowerLevels={this.mayChangePowerLevels}
                      type={Matrix.EventType.SpaceChild}
                      requiredRole={state[Matrix.EventType.SpaceChild]}
                      label="Annotate"
                      member={this.member}
                      act="create annotations" />
                 : null
              }
            </Fragment>
                    : null
          }
          <div id="room-settings-submit-wrapper">
            <button disabled={!updated} className="styled-button" onClick={this.handleSubmit} >Save Changes</button>
            <button className="styled-button" onClick={this.cancel} >Cancel</button>
          </div>
          {typeof (state.progress) === 'string'
            ? <div id="room-settings-progress">
              {state.progress}
            </div>
            : state.progress?.total
              ? <div id="room-settings-progress">
              <progress class="styled-progress" max={state.progress.total} value={state.progress.loaded} />
            </div>
              : null
          }
        </form>
      </div>
    </Fragment>
  }
}

class ConfigurePowerForState extends Component {
  constructor (props) {
    super(props)
    this.initialPowerLevel = this.getPowerLevelForStateEvent()
    this.mayChangePowerLevel = this.props.mayChangePowerLevels && this.props.member.powerLevel >= this.initialPowerLevel
    this.initialRole = this.initialPowerLevel === 100
      ? 'admin'
      : this.initialPowerLevel === 50
        ? 'mod'
        : this.initialPowerLevel === 0
          ? 'member'
          : 'custom'
  }

  getPowerLevelForStateEvent = _ => {
    if (this.props.type in (this.props.powerLevels?.events || {})) return this.props.powerLevels.events[this.props.type]
    let sendStatePowerLevel = 50
    if (this.props.powerLevels) {
      const pl = this.props.powerLevels?.state_default
      if (Number.isSafeInteger(pl)) sendStatePowerLevel = pl
    }
    return sendStatePowerLevel
  }

  handleChange = e => {
    if (e.target.value === this.initialRole) this.props.setPowerLevelRole(this.props.type, undefined)
    else this.props.setPowerLevelRole(this.props.type, e.target.value)
  }

  render (props) {
    const currentRole = props.requiredRole || this.initialRole
    return <Fragment>
        <label htmlFor={props.label}>{props.label}</label>
        <select class="styled-input" value={currentRole} disabled={!this.mayChangePowerLevel} name={props.label} onchange={this.handleChange}>
          <option disabled={props.member.powerLevel < 100} value="admin">Administrators only</option>
          <option disabled={props.member.powerLevel < 50} value="mod">Moderators and above</option>
          <option value="member">Any member</option>
          {this.initialRole === 'custom' ? <option value="custom">Custom Value</option> : null}
        </select>
        <div class="room-settings-info">
          {currentRole === 'admin'
            ? `Only admins can ${props.act}`
            : currentRole === 'mod'
              ? `Admins and moderators can ${props.act}`
              : currentRole === 'member'
                ? `Any room member can ${props.act}`
                : `Powerlevel ${this.initialPowerLevel} is required to ${props.act}`
          }
        </div>
      </Fragment>
  }
}

class ConfigurePowerForKey extends Component {
  constructor (props) {
    super(props)
    this.initialPowerLevel = this.getPowerLevelForKey()
    this.mayChangePowerLevel = this.props.mayChangePowerLevels && this.props.member.powerLevel >= this.initialPowerLevel
    this.initialRole = this.initialPowerLevel === 100
      ? 'admin'
      : this.initialPowerLevel === 50
        ? 'mod'
        : this.initialPowerLevel === 0
          ? 'member'
          : 'custom'
  }

  getPowerLevelForKey = _ => {
    if (this.props.powerLevels && this.props.powerKey in this.props.powerLevels) return this.props.powerLevels[this.props.powerKey]
    if (this.props.powerKey === 'events_default' || this.props.powerKey === 'invite') return 0
    return 50
  }

  handleChange = e => {
    if (e.target.value === this.initialRole) this.props.setPowerLevelRole(this.props.powerKey, undefined)
    else this.props.setPowerLevelRole(this.props.powerKey, e.target.value)
  }

  render (props) {
    const currentRole = props.requiredRole || this.initialRole
    return <Fragment>
        <label htmlFor={props.label}>{props.label}</label>
        <select class="styled-input" value={currentRole} disabled={!this.mayChangePowerLevel} name={props.label} onchange={this.handleChange}>
          <option disabled={props.member.powerLevel < 100} value="admin">Administrators only</option>
          <option disabled={props.member.powerLevel < 50} value="mod">Moderators and above</option>
          <option value="member">Any member</option>
          {this.initialRole === 'custom' ? <option value="custom">Custom Value</option> : null}
        </select>
        <div class="room-settings-info">
          {currentRole === 'admin'
            ? `Only admins can ${props.act}`
            : currentRole === 'mod'
              ? `Admins and moderators can ${props.act}`
              : currentRole === 'member'
                ? `Any room member can ${props.act}`
                : `Powerlevel ${this.initialPowerLevel} is required to ${props.act}`
          }
        </div>
      </Fragment>
  }
}

function CreatorList (props) {
  if (props.creators.size === 0) return null
  return <div class="room-settings-role-list">
    <h5>Creators</h5>
    {[...props.creators].map(user => <div class="room-settings-otherrole-listing" key={user}>{user}</div>)}
  </div>
}

class AdminList extends Component {
  constructor (props) {
    super(props)
    this.state = { search: '' }
  }

  getAdmins = _ => {
    const admins = []
    for (const user in this.props.users) {
      if (this.props.users[user] === 100) {
        const activated = !(user in this.props.initialUsers) ||
          this.props.initialUsers[user] !== this.props.users[user]
        admins.push(<RoleListing
          activated={activated}
          toggleRole={this.toggleAdmin}
          mayChangePowerLevels={this.props.mayChangePowerLevels}
          member={this.props.member}
          key={user}
          user={user}
          power={100}
          />)
      }
    }
    for (const user in this.props.initialUsers) {
      if (this.props.initialUsers[user] === 100 && !(user in this.props.users)) {
        admins.push(<RoleListing
          deactivated
          toggleRole={this.toggleAdmin}
          mayChangePowerLevels={this.props.mayChangePowerLevels}
          member={this.props.member}
          key={user}
          user={user}
          power={100}
          />)
      }
    }
    if (admins.length > 0) return admins
    return <div class="room-settings-role-empty">{this.props.creators.size > 0 ? 'None' : 'No admins!'}</div>
  }

  toggleAdmin = user => {
    const newUsers = Object.assign({}, this.props.users)
    if (newUsers[user] !== 100) newUsers[user] = 100
    else delete newUsers[user]
    this.props.setUsers(newUsers)
  }

  addAdmin = user => {
    const newUsers = Object.assign({}, this.props.users)
    if (newUsers[user] !== 100) newUsers[user] = 100
    this.props.setUsers(newUsers)
  }

  canAdd = this.props.mayChangePowerLevels && this.props.member.powerLevel >= 100

  render (props) {
    return <div class="room-settings-role-list">
      <h5>Administrators</h5>
      {this.getAdmins()}
      {this.canAdd ? <AddRole initialUsers={props.initialUsers} creators={props.creators} member={props.member} addRole={this.addAdmin} room={props.room}/> : null}
    </div>
  }
}

class AddRole extends Component {
  constructor (props) {
    super(props)
    this.state = { search: '' }
  }

  searchInput = createRef()

  handleInput = e => this.setState({ search: e.target.value })

  setSearch = search => this.setState({ search })

  popupActions = { '@': props => <PopupMenu.Members roomId={this.props.room.roomId} {...props} />, }

  addRole = userId => {
    this.setSearch('')
    const targetUserId = userId.trim()
    if (!targetUserId || this.props.creators.has(targetUserId)) return
    if (Client.client.getUserId() !== targetUserId) {
      const theirPower = this.props.room.getMember(targetUserId)?.powerLevel ?? this.props.initialUsers?.[targetUserId] ?? 0
      if (theirPower >= this.props.member.powerLevel) return // TODO could trigger a transitent explainer here.
    }
    this.props.addRole(targetUserId)
  }

  render (props, state) {
    return <div class="room-settings-add-role">
      <span class="small-icon">{Icons.userPlus}</span>
      <div class="room-settings-add-role-input-wrapper">
        <input ref={this.searchInput} oninput={this.handleInput} value={state.search} type="text" class="styled-input" />
        <PopupMenu.Menu
          below={true}
          textValue={state.search}
          textarea={this.searchInput}
          actions={this.popupActions}
          getSelection={this.addRole}
        />
      </div>
    </div>
  }
}

class ModList extends Component {
  getMods = _ => {
    const mods = []
    for (const user in this.props.users) {
      if (this.props.users[user] === 50) {
        const activated = !(user in this.props.initialUsers) ||
          this.props.initialUsers[user] !== this.props.users[user]
        mods.push(<RoleListing
          activated={activated}
          toggleRole={this.toggleMod}
          mayChangePowerLevels={this.props.mayChangePowerLevels}
          member={this.props.member}
          key={user}
          user={user}
          power={50} />)
      }
    }
    for (const user in this.props.initialUsers) {
      if (this.props.initialUsers[user] === 50 && !(user in this.props.users)) {
        mods.push(<RoleListing
          deactivated
          toggleRole={this.toggleMod}
          mayChangePowerLevels={this.props.mayChangePowerLevels}
          member={this.props.member}
          key={user}
          user={user}
          power={50} />)
      }
    }
    if (mods.length > 0) return mods
    return <div class="room-settings-role-empty">None</div>
  }

  toggleMod = user => {
    const newUsers = Object.assign({}, this.props.users)
    if (newUsers[user] !== 50) newUsers[user] = 50
    else delete newUsers[user]
    this.props.setUsers(newUsers)
  }

  addMod = user => {
    const newUsers = Object.assign({}, this.props.users)
    if (newUsers[user] !== 50) newUsers[user] = 50
    this.props.setUsers(newUsers)
  }

  canAdd = this.props.mayChangePowerLevels && this.props.member.powerLevel >= 50

  render (props) {
    return <div class="room-settings-role-list">
      <h5>Moderators</h5>
      {this.getMods()}
      {this.canAdd ? <AddRole initialUsers={props.initialUsers} creators={props.creators} member={props.member} addRole={this.addMod} room={props.room}/> : null}
    </div>
  }
}

class RoleListing extends Component {
  handleClick = _ => { this.props.toggleRole(this.props.user) }

  render (props) {
    const canToggle = props.mayChangePowerLevels && (
      props.user === Client.client.getUserId() ||
      props.activated ||
      props.power < props.member.powerLevel
    )
    return <button type="button"
        data-role-deactivated={props.deactivated}
        data-role-toggleable={canToggle}
        onclick={canToggle ? this.handleClick : null}
        class="room-settings-role-listing">
        <span class="small-icon">{props.deactivated ? Icons.userPlus : Icons.userMinus}</span>
        <span class="room-settings-role-user"> {props.user}</span>
        {props.activated ? <span class="room-settings-role-change-info">will be added to this role</span> : null}
        {props.deactivated ? <span class="room-settings-role-change-info">will be removed from this role</span> : null}
        {(props.deactivated || props.activated) && Client.client.getUserId() === props.user
          ? <span style={{ marginTop: '5px', color: 'red' }} class="room-settings-role-change-info">
                <b>Warning</b>: changing your own role can be irreversible, and can cause you to lose control of the room.
            </span>
          : null
        }
      </button>
  }
}

class OtherRoleList extends Component {
  getOtherRoles = _ => {
    const others = []
    for (const user in this.props.users) {
      if (this.props.users[user] !== 100 && this.props.users[user] !== 50) { others.push(<div class="room-settings-otherrole-listing" key={user}>{user}</div>) }
    }
    if (others.length > 0) return others
    return null
  }

  render () {
    if (!this.getOtherRoles()) return null
    return <div class="room-settings-role-list">
      <h5>Other Roles</h5>
      {this.getOtherRoles()}
    </div>
  }
}
