import superdoc = require('superdoc');

type IsAny<T> = 0 extends 1 & T ? true : false;
type AssertNotAny<T> = IsAny<T> extends true ? never : true;

const _rootIsTyped: AssertNotAny<typeof superdoc> = true;
const _SuperDoc: AssertNotAny<typeof superdoc.SuperDoc> = true;
const _createTheme: AssertNotAny<typeof superdoc.createTheme> = true;
const _defineExtension: AssertNotAny<typeof superdoc.defineSuperDocExtension> = true;

const _instance = new superdoc.SuperDoc({
  selector: '#editor',
});

void _rootIsTyped;
void _SuperDoc;
void _createTheme;
void _defineExtension;
void _instance;

import collaboration = require('superdoc/collaboration');
const _collaborationResolver: (documentId: string) => string = collaboration.resolveCollaborationRoomName;
void _collaborationResolver;

// @ts-expect-error superdoc/url is ES-only; CommonJS cannot require it.
import urlEntry = require('superdoc/url');
void urlEntry;
