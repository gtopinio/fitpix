# image-intake Specification

## Purpose
Lets users assemble a queue of local images and understand what each one is before compressing it.

## Requirements

### Requirement: Adding images
The system SHALL accept multiple images by file picker and drag and drop, including further additions to a non-empty queue, with no fixed limit on image count.

#### Scenario: Adding to an existing queue
- **WHEN** the queue has 3 images and the user drops 2 more
- **THEN** the queue shows 5 images and existing results are unchanged

### Requirement: Image details
The system SHALL show each image's preview, filename, dimensions, format, and file size.

#### Scenario: Valid image
- **WHEN** a JPEG is added
- **THEN** all five details appear for it

### Requirement: Supported input
The system SHALL accept JPEG, PNG, still WebP, and still AVIF, identified by file content, and SHALL reject everything else with a reason.

#### Scenario: Wrong extension
- **WHEN** a PNG file is named `photo.jpg`
- **THEN** it is treated as PNG

#### Scenario: Unsupported file
- **WHEN** a HEIC file or a document is added
- **THEN** it is not queued and the user sees why
- **AND** other files in the same selection are queued

#### Scenario: Browser cannot decode AVIF
- **WHEN** an AVIF file is added in a browser that cannot decode it
- **THEN** it is marked Failed with that reason

### Requirement: Animated images
The system SHALL reject animated images and explain that animation is not supported.

#### Scenario: Animated WebP
- **WHEN** an animated WebP is added
- **THEN** it is not queued and the message mentions animation

### Requirement: Oversized images
The system SHALL reject an image whose pixel count exceeds the device limit and state the limit.

#### Scenario: Image too large
- **WHEN** an image above the limit is added
- **THEN** it is not processed and the rest of the queue is unaffected

### Requirement: Identical images
The system SHALL skip files with identical content to a queued image and offer to add them anyway. Files that only share a name SHALL both be queued.

#### Scenario: Same file twice
- **WHEN** an already queued file is added again
- **THEN** it is skipped and an "Add anyway" action is offered

#### Scenario: Same name, different content
- **WHEN** two different files named `IMG.jpg` are added
- **THEN** both are queued

### Requirement: Removing images
The system SHALL let users remove one image, remove all failed images, or clear the queue.

#### Scenario: Removing during processing
- **WHEN** the user removes an image that is processing
- **THEN** its work stops and the batch continues
