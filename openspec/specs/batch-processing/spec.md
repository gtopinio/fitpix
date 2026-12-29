# batch-processing Specification

## Purpose
Processes large batches reliably on the user's device while the interface stays usable.

## Requirements

### Requirement: Queued processing
The system SHALL process images through a queue that limits simultaneous work by device capability and image size.

#### Scenario: Large batch
- **WHEN** 200 images are compressed
- **THEN** all reach a final state while the page stays responsive to input

### Requirement: Progress
The system SHALL show each image's state and the overall completed count.

#### Scenario: Batch running
- **WHEN** 4 of 10 images are finished
- **THEN** overall progress shows 4 of 10

### Requirement: Cancel
The system SHALL let users cancel a running batch and keep finished results.

#### Scenario: Cancel midway
- **WHEN** the user cancels
- **THEN** unfinished images return to Ready and finished results remain

### Requirement: Failure isolation and retry
The system SHALL mark a failed image Failed with a reason, continue the batch, and allow retry.

#### Scenario: Corrupt file
- **WHEN** one image cannot be decoded
- **THEN** the others complete and the failed one offers Retry and Remove

### Requirement: Settings changes
The system SHALL discard a result when the settings that produced it change.

#### Scenario: New global target
- **WHEN** the global target changes after compression
- **THEN** images without overrides return to Ready and overridden images keep their results
