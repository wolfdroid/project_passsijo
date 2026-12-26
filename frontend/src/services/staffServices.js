import { createStaffOpsApi } from './staffOpsApi.js';
import { createStaffOpsWriteApi } from './staffOpsWriteApi.js';
import { createStaffOpsWriteTransport } from './staffOpsWriteTransport.js';
import { createStaffModerationApi } from './staffModerationApi.js';
import { createStaffModerationWriteApi } from './staffModerationWriteApi.js';
import { createStaffModerationWriteTransport } from './staffModerationWriteTransport.js';
import { createStaffResearchApi } from './staffResearchApi.js';
import { createStaffResearchWriteApi } from './staffResearchWriteApi.js';
import { createStaffResearchWriteTransport } from './staffResearchWriteTransport.js';
import { createStaffSupportApi } from './staffSupportApi.js';
import { createStaffSupportWriteApi } from './staffSupportWriteApi.js';
import { createStaffSupportWriteTransport } from './staffSupportWriteTransport.js';
import { createStaffRevealApi } from './staffRevealApi.js';
import { createStaffSummaryApi } from './staffSummaryApi.js';
import { createStaffReadTransport } from './staffReadTransport.js';
import { getAuthTransport } from './authServices.js';
import { useAuthStore } from '../stores/useAuthStore.js';

/** The staff services of the running app, built once on first use (like services/readTransport.js for the customer). The write API gets the same app auth transport (Bearer) but only the two operations of staffOpsWritePolicy.js, sent with replay 'never'. */
let staffReadTransport = null;
let staffSummaryApi = null;
let staffOpsApi = null;
let staffOpsWriteApi = null;
let staffSupportApi = null;
let staffSupportWriteApi = null;
let staffModerationApi = null;
let staffModerationWriteApi = null;
let staffResearchApi = null;
let staffResearchWriteApi = null;
let staffRevealApi = null;

const readAuth = () => {
  const { status, generation } = useAuthStore.getState();
  return { status, generation };
};

export function getStaffReadTransport() {
  if (staffReadTransport === null) staffReadTransport = createStaffReadTransport(getAuthTransport());
  return staffReadTransport;
}

export function getStaffSummaryApi() {
  if (staffSummaryApi === null) staffSummaryApi = createStaffSummaryApi(getStaffReadTransport());
  return staffSummaryApi;
}

/** One customer's full username, audited by the server (the eye button of the staff pages). */
export function getStaffRevealApi() {
  if (staffRevealApi === null) staffRevealApi = createStaffRevealApi(getAuthTransport());
  return staffRevealApi;
}

/** The three Staff Ops reads (service controls, status, dead outbox). */
export function getStaffOpsApi() {
  if (staffOpsApi === null) staffOpsApi = createStaffOpsApi(getStaffReadTransport());
  return staffOpsApi;
}

/** The two Staff Ops writes (switch a service, replay a dead event). */
export function getStaffOpsWriteApi() {
  if (staffOpsWriteApi === null) staffOpsWriteApi = createStaffOpsWriteApi({ writeTransport: createStaffOpsWriteTransport({ transport: getAuthTransport(), getAuth: readAuth }) });
  return staffOpsWriteApi;
}

/** The two Staff Support reads (the queue, one case with its internal notes). */
export function getStaffSupportApi() {
  if (staffSupportApi === null) staffSupportApi = createStaffSupportApi(getStaffReadTransport());
  return staffSupportApi;
}

/** The three Staff Support writes (take a case, reply or write a note, resolve). */
export function getStaffSupportWriteApi() {
  if (staffSupportWriteApi === null) staffSupportWriteApi = createStaffSupportWriteApi({ writeTransport: createStaffSupportWriteTransport({ transport: getAuthTransport(), getAuth: readAuth }) });
  return staffSupportWriteApi;
}


/** The four Staff Moderation reads (the queue, one revision, the restrictions of a user, an attachment as a file). */
export function getStaffModerationApi() {
  if (staffModerationApi === null) staffModerationApi = createStaffModerationApi(getStaffReadTransport());
  return staffModerationApi;
}

/** The three Staff Moderation writes (decide about a revision, restrict a user, revoke a restriction). */
export function getStaffModerationWriteApi() {
  if (staffModerationWriteApi === null) staffModerationWriteApi = createStaffModerationWriteApi({ writeTransport: createStaffModerationWriteTransport({ transport: getAuthTransport(), getAuth: readAuth }) });
  return staffModerationWriteApi;
}

/** The seven Staff Research reads (the list, a document, its grants, the authors, the scan state of an upload, the review PDF, what the assistant knows). */
export function getStaffResearchApi() {
  if (staffResearchApi === null) staffResearchApi = createStaffResearchApi(getStaffReadTransport());
  return staffResearchApi;
}

/** The nine Staff Research writes (upload a PDF, a document, a version, a workflow step, a grant, an author). */
export function getStaffResearchWriteApi() {
  if (staffResearchWriteApi === null) staffResearchWriteApi = createStaffResearchWriteApi({ writeTransport: createStaffResearchWriteTransport({ transport: getAuthTransport(), getAuth: readAuth }) });
  return staffResearchWriteApi;
}
