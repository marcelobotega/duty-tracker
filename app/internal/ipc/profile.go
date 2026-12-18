package ipc

import (
	"github.com/marcelorodrigo/duty-tracker/app/internal/contract"
	"github.com/marcelorodrigo/duty-tracker/app/internal/domain"
	"github.com/marcelorodrigo/duty-tracker/app/internal/usecase"
)

// ProfileService is the bound service for the profile namespace: profile:get, create, update and
// delete.
type ProfileService struct {
	create func(domain.ProfileInput) (contract.EngineerProfileResponse, error)
	get    func() (contract.EngineerProfileResponse, error)
	update func(domain.ProfileInput) (contract.EngineerProfileResponse, error)
	delete func() error
}

// NewProfileService wires the four profile use cases to the repository and clock.
func NewProfileService(profiles usecase.ProfileRepository, clock domain.Clock) *ProfileService {
	return &ProfileService{
		create: usecase.CreateProfile(profiles, clock),
		get:    usecase.GetProfile(profiles),
		update: usecase.UpdateProfile(profiles),
		delete: usecase.DeleteProfile(profiles),
	}
}

// Create answers profile:create.
func (s *ProfileService) Create(input contract.EngineerProfileInput) (contract.EngineerProfileResponse, error) {
	return Execute("profile:create", input, validateProfileInput, func(input contract.EngineerProfileInput) (contract.EngineerProfileResponse, error) {
		return s.create(profileInputFromContract(input))
	})
}

// Get answers profile:get.
func (s *ProfileService) Get() (contract.EngineerProfileResponse, error) {
	return Execute("profile:get", struct{}{}, nil, func(struct{}) (contract.EngineerProfileResponse, error) {
		return s.get()
	})
}

// Update answers profile:update.
func (s *ProfileService) Update(input contract.EngineerProfileInput) (contract.EngineerProfileResponse, error) {
	return Execute("profile:update", input, validateProfileInput, func(input contract.EngineerProfileInput) (contract.EngineerProfileResponse, error) {
		return s.update(profileInputFromContract(input))
	})
}

// Delete answers profile:delete.
func (s *ProfileService) Delete() error {
	_, err := Execute("profile:delete", struct{}{}, nil, func(struct{}) (struct{}, error) {
		return struct{}{}, s.delete()
	})

	return err
}
