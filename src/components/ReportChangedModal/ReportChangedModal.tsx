"use client";

import {
  Button,
  Modal,
  ModalBody,
  ModalContent,
  ModalFooter,
  ModalHeader,
} from "@heroui/react";

type ReportChangedModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onReload: () => void;
  isReloading: boolean;
};

export default function ReportChangedModal({
  isOpen,
  onClose,
  onReload,
  isReloading,
}: ReportChangedModalProps) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} placement="top-center">
      <ModalContent>
        <ModalHeader>Your edits were not saved</ModalHeader>
        <ModalBody>
          <p>
            This report changed since you opened it. Reload it to get the latest
            version, then make your edits again. Reloading discards the edits on
            this page.
          </p>
        </ModalBody>
        <ModalFooter>
          <Button color="default" variant="flat" onPress={onClose} isDisabled={isReloading}>
            Close
          </Button>
          <Button color="primary" onPress={onReload} isLoading={isReloading}>
            Reload
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
